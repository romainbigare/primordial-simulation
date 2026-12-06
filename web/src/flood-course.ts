// A flood's course on the page (docs/handover.md 10.6, 11.3): a wave that comes ashore, or a storm that breaks, begins the
// core's course of the flood (wasm/src/course.rs: a shallow-liquid run over the terrain's samples in time). The course runs
// in the world's worker at the pace of the page's own clock, `speed` s of course for each real second, and each frame it
// answers (the depth, the velocity and the arrival time of the liquid over a box of samples) comes here. The live layer
// (flood-live.ts) draws the frames at the clock's moment, between the two that bracket it; nothing of the flood on screen
// is the page's own guess. Once the course has played out, or the world is to play or undo, the core lays the flood on the
// world (`course_end`), and the layer lets go of its last frame as the map's own sheet stands.
import { unhalf } from './canopy';

/** What begins a course: the brush's place (squares), radius and amount (m: a wave's height, a deluge's depth), the brush
 * tool of the core (god-tools.ts `GodTool.code`, `surge`) and the course's speed (s of course for each real s). */
export interface CourseSpec { at: [number, number]; radiusM: number; amountM: number; tool: number; speed: number }

/** One frame of a course: the box of terrain samples it spans (its first column and row, its width and height), the course
 * time it stands at (s), whether the course ended there and, a sample each of four numbers: the depth of the liquid over
 * its ground (m), the velocity east and south (m/s) and when the liquid first stood there (s into the course, -1: not yet). */
export interface CourseFrame { first: [number, number]; w: number; h: number; time: number; over: boolean; data: Float32Array }

/** The worker's side of a course (live.ts `Live`). Each answers once, in the order asked. */
export interface CourseLink {
  begin(spec: CourseSpec, answer: (began: boolean) => void): void;
  join(spec: CourseSpec, answer: (joined: boolean) => void): void;
  advance(until: number, answer: (frame: CourseFrame) => void): void;
  /** Lay the course on the world (answered as a brush's stroke is: `God.brushed`). */
  end(): void;
}

/** The course of a surge (a wave that came ashore) runs this many s of course for each real second: a wave's run-in (some
 * minutes of course) takes several seconds on the screen, and the backwash after it can be watched. */
export const SURGE_SPEED = 30;

/** Frames are asked for this many s of real time ahead of the clock, so the frame after the one shown has come by the time it
 * is wanted. */
const AHEAD_S = 0.6;
/** The frames kept: the two the clock stands between, and the next to come. */
const FRAMES_KEPT = 3;
/** The live layer lets go of the last frame over this long once the map's own sheet stands, ms. */
export const HANDOVER_MS = 1200;

/** The frame the worker answered as bytes (wasm/src/course.rs `course_advance`): its box, its time, whether it ended, and
 * the arrays of the samples row by row (arrival f32, then depth, velocity east and south as half floats). */
export function courseFrameOf(b: Uint8Array): CourseFrame | null {
  if (b.length < 24) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), w = v.getUint32(8, true), h = v.getUint32(12, true), n = w * h;
  const data = new Float32Array(4 * n), halves = 24 + 4 * n;
  for (let i = 0; i < n; i++) {
    const arrive = v.getFloat32(24 + 4 * i, true);
    data[4 * i] = unhalf(v.getUint16(halves + 2 * i, true));
    data[4 * i + 1] = unhalf(v.getUint16(halves + 2 * n + 2 * i, true));
    data[4 * i + 2] = unhalf(v.getUint16(halves + 4 * n + 2 * i, true));
    data[4 * i + 3] = Number.isFinite(arrive) ? arrive : -1;
  }
  return { first: [v.getUint32(0, true), v.getUint32(4, true)], w, h, time: v.getFloat32(16, true), over: v.getUint32(20, true) !== 0, data };
}

/** What the layer draws at a moment: the frame before and the latest it stands between, the share between them, the course
 * time shown (s) and how much of the last frame still stands (1 while the course runs). */
export interface CourseView { from: CourseFrame; to: CourseFrame; share: number; time: number; stands: number }

export class FloodCourse {
  /** `link`: the live world's worker, where there is one; `wake`: told when a course begins, so the page's timer beats for it. */
  constructor(private link: () => CourseLink | null, private wake: () => void) {}

  private phase: 'none' | 'beginning' | 'running' | 'laying' = 'none';
  private speed = 1;
  /** When the course began (the page's clock, ms), the frames it holds, whether one is asked for and not answered. */
  private t0 = 0;
  private frames: CourseFrame[] = [];
  private waiting = false;
  /** When the map's own sheet began to stand over the last frame (ms; 0: not yet). */
  private handed = 0;
  /** Told when the core refused to begin a course (there is no flood there). */
  onRefused: (() => void) | null = null;

  /** Whether a course is on the screen: under way, or its last frame standing till the map's own sheet has taken over. */
  active(): boolean { return this.phase !== 'none'; }

  /** Whether a course is under way and not laid: the world is not to play or be edited before it is (`finish`). */
  running(): boolean { return this.phase === 'beginning' || this.phase === 'running'; }

  /** A wave comes ashore, or a storm breaks, at `now` (ms): join the course under way, or begin one (where the core cannot join
   * it: the flood rises from liquid the course runs over, or the course has ended). */
  start(spec: CourseSpec, now: number): void {
    const link = this.link();
    if (!link) return;
    if (!this.running()) { this.begin(link, spec, now); return; }
    link.join(spec, joined => { if (!joined) this.begin(link, spec, performance.now()); });
  }

  /** A course of its own begins at `now` (ms): the one before it, if any, is let go. */
  private begin(link: CourseLink, spec: CourseSpec, now: number): void {
    this.reset();
    this.phase = 'beginning'; this.t0 = now; this.speed = spec.speed;
    link.begin(spec, began => {
      if (this.phase !== 'beginning') return;
      this.phase = began ? 'running' : 'none';
      if (!began) this.onRefused?.();
    });
    this.wake();
  }

  /** The course time the clock stands at `now` (ms), s. */
  private clock(now: number): number { return Math.max((now - this.t0) / 1000, 0) * this.speed; }

  /** At each beat of the live layer: ask for the frames the clock will want soon, and lay the flood once the clock has played
   * the course out. */
  tick(now: number): void {
    if (this.phase !== 'running') return;
    const last = this.frames[this.frames.length - 1], link = this.link();
    if (!link) return;
    if (last?.over && this.clock(now) >= last.time) { this.finish(); return; }
    const until = this.clock(now) + AHEAD_S * this.speed;
    if (this.waiting || last?.over || (last && last.time >= until)) return;
    this.waiting = true;
    link.advance(until, frame => {
      this.waiting = false;
      if (this.phase !== 'running') return;
      this.frames = [...this.frames, frame].slice(-FRAMES_KEPT);
    });
  }

  /** Whether the frames the clock stands between at `now` (ms) have come: a picture of a held clock waits for it. */
  ready(now: number): boolean {
    if (this.phase === 'beginning') return false;
    if (this.phase !== 'running') return !this.waiting;
    const last = this.frames[this.frames.length - 1];
    return !this.waiting && last !== undefined && (last.time >= this.clock(now) || last.over);
  }

  /** The course ends now: the core lays the flood on the world (the answer is a brush's, `God.brushed`) and the layer keeps
   * its last frame till the map's sheet stands (`laid`). A course not begun yet, or not under way, does nothing. */
  finish(): void {
    if (!this.running()) return;
    this.phase = 'laying';
    this.link()?.end();
  }

  /** The map shows the flood as the world stands it now (the frame of `course_end` is drawn) at `now` (ms): the last frame
   * lets go over `HANDOVER_MS`. */
  laid(now: number): void { if (this.phase === 'laying' && !this.handed) this.handed = now; }

  /** What the layer draws at `now` (ms), or null. */
  view(now: number): CourseView | null {
    const fs = this.frames;
    if (!this.active() || !fs.length) return null;
    const t = this.clock(now), last = fs[fs.length - 1];
    let k = fs.findIndex(f => f.time > t);
    if (k < 0) k = fs.length;
    const to = fs[Math.min(k, fs.length - 1)], from = fs[Math.max(Math.min(k, fs.length - 1) - 1, 0)];
    const share = to.time > from.time ? Math.min(Math.max((t - from.time) / (to.time - from.time), 0), 1) : 1;
    const gone = this.handed ? Math.min((now - this.handed) / HANDOVER_MS, 1) : 0;
    if (gone >= 1) { this.reset(); return null; }
    const time = this.phase === 'laying' ? last.time : Math.min(t, last.time);
    return { from, to, share, time, stands: 1 - gone };
  }

  /** The world is new or the link is gone: forget the course. */
  reset(): void {
    this.phase = 'none'; this.frames = []; this.waiting = false; this.handed = 0;
  }
}
