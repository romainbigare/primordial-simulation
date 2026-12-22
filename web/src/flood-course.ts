// A flood's course on the page (docs/handover.md 10.6, 10.9, 11.3): a wave that comes ashore, or a storm's rain when its
// stroke ends, begins the core's course of the flood (wasm/src/course.rs: a shallow-liquid run over the terrain's samples in
// time); a later wave or rain joins the course under way, at the course time its coming ashore stands at (fixed by the
// stroke, not by when a frame ran: the course is not run past the next wave to come, `pending`). One course at a time: where the core cannot join one more to it,
// the course under way is laid first and a new one begins. The course runs in the world's worker at the pace of its own
// clock (`courseTime`: course seconds from the scene seconds since it began: scene-clock.ts, which stands still while the page is
// hidden), asked at the beats of the page's one real-time timer (ticks.ts, through the live layer) for the frames the clock will want soon.
// The live layer (flood-live.ts) draws the state between the two frames that bracket the clock. Once the course has played
// out, or its event is cut short, the core lays the flood on the world (`course_end`); the layer keeps
// the last frame till the map shows the world it laid, whose water left standing it then draws by the same path.
import { unhalf } from './canopy';
import { scene } from './scene-clock';
import { samplesAt, siltAt, siltBytes, swollenAt, swollenBytes } from './flood-state';
import type { Swollen } from './flood-state';

/** How a course's clock runs: course s a scene s at its start, and the scene s over which that speed doubles (Infinity: it
 * never does). */
export interface Pace { speed: number; doublingS: number }

/** A wave's course (a surge) runs at `SURGE_PACE`: the run-in of a wave (a few minutes of course) takes several seconds on
 * the screen, and the hour of draining after it, as its speed doubles, about a dozen more. */
export const SURGE_PACE: Pace = { speed: 30, doublingS: 4 };
/** A storm's course (a deluge: a day of rain and the hour after) runs at an even `DELUGE_PACE`: about 13 s on the screen. */
export const DELUGE_PACE: Pace = { speed: 7200, doublingS: Infinity };

/** The course time, s, `real` scene s after a course began at pace `p`: `speed` × real time, its speed doubling every
 * `doublingS` (the integral of speed × 2^(t / doublingS)). */
export function courseTime(p: Pace, real: number): number {
  if (!Number.isFinite(p.doublingS)) return p.speed * real;
  const k = p.doublingS / Math.LN2;
  return p.speed * k * (Math.exp(real / k) - 1);
}

/** The course seconds a scene second at `real` scene s after a course began at pace `p` (the slope of `courseTime`). */
export function courseSpeed(p: Pace, real: number): number {
  return Number.isFinite(p.doublingS) ? p.speed * Math.pow(2, real / p.doublingS) : p.speed;
}

/** What begins or joins a course: the brush's place (squares), radius and amount (m: a wave's height, a deluge's depth)
 * and the brush tool of the core (god-tools.ts `GodTool.code`, `surge`). */
export interface CourseSpec { at: [number, number]; radiusM: number; amountM: number; tool: number }

/** One frame of a course: the box of terrain samples it spans (its first column and row, its width and height), the course
 * time it stands at (s), whether the course ended there and, of each sample four numbers: the depth of the liquid over its
 * ground (m, 0 over the open liquid), the velocity east and south (m/s) and when the liquid first stood there (s into the
 * course; NaN: not yet; −∞: long ago, as the water a course left stands: flood-state.ts `standingOf`); of each sample
 * its force so far, four numbers (`force`: the most of its depth squared times its speed squared, m⁴/s², the most of its
 * speed squared, m²/s², and the way it ran east and south when it pressed most, a unit vector; all 0 in the water a
 * course left); the samples of the open liquid its backwash has run into so far, where its silt is (none in the
 * water a course left: `Land.standing` holds that silt); and the channels it swells now (`swollen`: of the flow its channel
 * carries, `Frame::channel`; none in the water a course left: the map's flood holds those); and the samples the laying
 * would keep as flooded now (`marked`: the flood's mark, `Frame::marked`; none in the water a course left, as `swollen`). */
export interface CourseFrame { first: [number, number]; w: number; h: number; time: number; over: boolean; data: Float32Array; force: Float32Array; silt: number[]; swollen: Swollen[]; marked: number[] }

/** The worker's side of a course (live.ts `Live`). Each answers once, in the order asked. */
export interface CourseLink {
  begin(spec: CourseSpec, answer: (began: boolean) => void): void;
  /** Join the course under way at its time `time` (s; the worker runs it there first). */
  join(spec: CourseSpec, time: number, answer: (joined: boolean) => void): void;
  /** Begin (or join) the courses of the rain the stroke under way kept (wasm/src/course.rs `course_rain`): whether one runs. */
  rain(answer: (began: boolean) => void): void;
  /** The course run to `until` s and its frame; null where the worker has no course (it was dropped or refused). */
  advance(until: number, answer: (frame: CourseFrame | null) => void): void;
  /** Lay the course on the world: whether that changed the world (the worker then posts the world's frame). */
  end(answer: (changed: boolean) => void): void;
}

/** Frames are asked for this many s of real time ahead of the clock, so the next is there by the time it is wanted. */
const AHEAD_S = 0.6;
/** The frames kept: those the clock stands between, and the next to come. */
const FRAMES_KEPT = 3;

/** The frame the worker answered as bytes (wasm/src/course.rs `course_advance`); null: no course. */
export function courseFrameOf(b: Uint8Array): CourseFrame | null {
  if (b.length < 24) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), w = v.getUint32(8, true), h = v.getUint32(12, true), n = w * h;
  const data = new Float32Array(4 * n), force = new Float32Array(4 * n), halves = 24 + 12 * n;
  const word = (at: number, i: number) => v.getFloat32(at + 4 * i, true), halfAt = (at: number, i: number) => unhalf(v.getUint16(at + 2 * i, true));
  for (let i = 0; i < n; i++) {
    data.set([halfAt(halves, i), halfAt(halves + 2 * n, i), halfAt(halves + 4 * n, i), word(24, i)], 4 * i);
    force.set([word(24 + 4 * n, i), word(24 + 8 * n, i), halfAt(halves + 6 * n, i), halfAt(halves + 8 * n, i)], 4 * i);
  }
  const silt = halves + 10 * n, swollen = silt + siltBytes(v, silt), marked = swollen + swollenBytes(v, swollen);
  return { first: [v.getUint32(0, true), v.getUint32(4, true)], w, h, time: v.getFloat32(16, true), over: v.getUint32(20, true) !== 0, data, force, silt: siltAt(v, silt), swollen: swollenAt(v, swollen), marked: samplesAt(v, marked) };
}

/** What the layer draws at a moment: the frame before and the latest it stands between, the share between them, the
 * course time shown (s), the scene time since the course began (s) and its pace
 * then (course s a real s, at the scene's speed; 1 once it no longer runs). */
export interface CourseView { from: CourseFrame; to: CourseFrame; share: number; time: number; realS: number; pace: number }

/** Where a course stands: none; asked to begin; under way; asked to be laid; laid, its last frame shown till the map shows it. */
type Phase = 'none' | 'beginning' | 'running' | 'laying' | 'laid';

export class FloodCourse {
  private phase: Phase = 'none';
  /** The course's number: an answer to an earlier course does nothing. */
  private id = 0;
  private pace: Pace = SURGE_PACE;
  /** When the course began (scene clock, ms). */
  private t0 = 0;
  /** What the last course's scene time since it began led the page's real seconds by when it was laid (the water it left
   * stands by the real clock, not the scene's). */
  private carry = 0;
  private frames: CourseFrame[] = [];
  private waiting = false;
  /** When the next wave to come ashore does (scene clock, ms; null: none is to come): the course is run no further. */
  pending: () => number | null = () => null;
  /** Told when a course is laid, or the core began none (the stroke that waits for it settles): whether it changed the world. */
  onDone: ((changed: boolean) => void) | null = null;
  /** Told when a course begins (true: the world holds, `WorldHold`) and when none stands any more: the page shows the world
   * laid, or the core began none, or it is forgotten (false). */
  onHold: (on: boolean) => void = () => {};
  private holding = false;

  /** `link`: the live world's worker, where there is one; `wake`: told when a course begins, so the page's timer beats. */
  constructor(private link: () => CourseLink | null, private wake: () => void) {}

  /** Whether a course is on the screen: under way, or its last frame standing till the map shows it laid. */
  active(): boolean { return this.phase !== 'none'; }

  /** Whether a course is asked for, under way or being laid: the stroke waits for it before it settles. */
  running(): boolean { return this.phase === 'beginning' || this.phase === 'running' || this.phase === 'laying'; }

  /** A wave comes ashore at `now` (scene ms, the time the stroke set for it): it joins the course under way at the course time
   * `now` stands at, else begins one at `pace`. Where the core cannot join it, the course under way is laid and this one
   * begins (the core never begins one over another: the worker answers in the order asked). */
  start(spec: CourseSpec, pace: Pace, now: number): void {
    const link = this.link();
    if (!link) return;
    if (this.phase !== 'beginning' && this.phase !== 'running') { this.begin(pace, now, (l, answer) => l.begin(spec, answer)); return; }
    const id = this.id;
    link.join(spec, this.clock(now), joined => {
      if (joined || id !== this.id) return;
      this.finish();
      this.begin(pace, now, (l, answer) => l.begin(spec, answer));
    });
  }

  /** A stroke ends with the rain it kept: its courses join the course under way (the core's `course_rain`), else begin one
   * at `pace`. */
  rain(pace: Pace, now: number): void {
    const link = this.link();
    if (!link) return;
    if (this.phase === 'beginning' || this.phase === 'running') { link.rain(() => {}); return; }
    this.begin(pace, now, (l, answer) => l.rain(answer));
  }

  /** A course of its own begins at `now` (ms), by `ask`. */
  private begin(pace: Pace, now: number, ask: (l: CourseLink, answer: (began: boolean) => void) => void): void {
    const link = this.link();
    if (!link) return;
    this.reset();
    const id = ++this.id;
    this.phase = 'beginning'; this.t0 = now; this.pace = pace;
    this.hold(true);
    ask(link, began => {
      if (id !== this.id || this.phase !== 'beginning') return;
      this.phase = began ? 'running' : 'none';
      if (!began) { this.hold(false); this.onDone?.(false); }
    });
    this.wake();
  }

  /** The scene time since the last course began, s (0 before any). */
  private sceneS(): number { return Math.max((scene.ms() - this.t0) / 1000, 0); }

  /** The course time of the scene time `ms`, s. */
  private clock(ms: number): number { return courseTime(this.pace, Math.max((ms - this.t0) / 1000, 0)); }

  /** The seconds the water the course left stands by: the page's real seconds, carried on from where the course's own ended. */
  standingS(): number { return performance.now() / 1000 + this.carry; }

  /** At each beat of the page's timer: ask for the frame the clock will want soon, and lay the flood once the clock has
   * played the course out. */
  tick(): void {
    const link = this.link(), now = scene.ms();
    if (this.phase !== 'running' || !link || this.waiting) return;
    const last = this.frames[this.frames.length - 1];
    if (last?.over) { if (this.clock(now) >= last.time) this.finish(); return; }
    const next = this.pending(), until = Math.min(courseTime(this.pace, this.sceneS() + AHEAD_S * scene.rate), next === null ? Infinity : this.clock(next));
    if (last && last.time >= until) return;
    this.waiting = true;
    const id = this.id;
    link.advance(until, frame => {
      if (id !== this.id) return;
      this.waiting = false;
      // (No frame: the worker holds no course any more; the course is over, and what waited on it goes on.)
      if (!frame) { this.forget(); this.onDone?.(false); return; }
      if (this.phase === 'running') this.frames = [...this.frames, frame].slice(-FRAMES_KEPT);
    });
  }

  /** Whether the frames the clock stands between now have come (a picture of a held clock waits for them). */
  ready(): boolean {
    const now = scene.ms();
    if (this.phase === 'beginning' || this.phase === 'laying') return false;
    if (this.phase !== 'running') return true;
    const last = this.frames[this.frames.length - 1];
    return !this.waiting && last !== undefined && (last.time >= this.clock(now) || last.over);
  }

  /** Lay the course asked for or under way on the world now: the core runs it to its end and lays its flood (`course_end`;
   * the worker answers in the order asked, so a course asked for is begun first). The layer keeps its last frame till the
   * map shows the world laid (`shown`). */
  finish(): void {
    const link = this.link();
    if ((this.phase !== 'beginning' && this.phase !== 'running') || !link) return;
    this.phase = 'laying';
    this.carry = this.sceneS() - performance.now() / 1000;
    const id = this.id;
    link.end(changed => {
      if (id !== this.id) return;
      this.phase = 'laid';
      // (A course that changed nothing brings no frame: its last frame goes at once.)
      if (!changed) this.forget();
      this.onDone?.(changed);
    });
  }

  /** Whether the course was laid and its last frame is kept till the map shows the world laid (`shown`). */
  laid(): boolean { return this.phase === 'laid'; }

  /** The map shows a frame the world's edits brought: the flood laid, whose standing water the layer draws from then on
   * (flood-live.ts), so the last frame goes. */
  shown(): void { if (this.phase === 'laid') this.forget(); }

  /** What the layer draws now, or null. */
  view(): CourseView | null {
    const now = scene.ms(), fs = this.frames;
    if (!fs.length) return null;
    const last = fs[fs.length - 1], t = this.phase === 'running' ? Math.min(this.clock(now), last.time) : last.time;
    const k = Math.max(fs.findIndex(f => f.time >= t), 0), to = fs[k], from = fs[Math.max(k - 1, 0)];
    const share = to.time > from.time ? Math.min(Math.max((t - from.time) / (to.time - from.time), 0), 1) : 1;
    const realS = this.sceneS(), pace = this.phase === 'running' ? courseSpeed(this.pace, realS) * scene.rate : 1;
    return { from, to, share, time: t, realS, pace };
  }

  /** Let the course go at once, laid or not (a new world; an undo, which takes back what it laid). */
  forget(): void {
    this.reset();
    this.hold(false);
  }

  private reset(): void {
    this.id++;
    this.phase = 'none'; this.frames = []; this.waiting = false;
  }

  /** The world holds while a course stands (`onHold`, told only when that changes). */
  private hold(on: boolean): void {
    if (on === this.holding) return;
    this.holding = on;
    this.onHold(on);
  }
}
