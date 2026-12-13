// The page's clock between two frames of the world: the one place that says where the picture stands between the frame
// before and the latest one. The core steps a month (or several) at a time and posts a frame; the page does not jump to
// it. Each layer that changes with the world keeps a "from" and a "to" state, and draws the state at `share`.
//
// The contract of a timed layer (the land's table, the rivers, the floods; later the animals, the people, the
// settlements, the fields):
//  - The clock is the only thing that computes a share. A layer reads `between.now()` (and, on the GPU,
//    web/shaders/lib/between.wgsl, which reads the same numbers from the live map's uniforms); it never times a blend
//    by itself.
//  - A layer keeps the state of the frame before (from) and of the latest frame (to), and turns from into to when
//    `frames` changes (a frame arrived): `from` becomes what `to` was, `to` is the new frame.
//  - Amounts (temperature, ice and snow, water depth, flood level, wetness, cover amounts) blend as numbers:
//    mix(from, to, share). What the picture shows (the snow line, the waterline, a channel's width) is worked out from
//    the blended numbers, never by blending pixels.
//  - Labels, ids and kinds that cannot blend switch from `from` to `to` at a time of the share that is seeded by the
//    place (between.wgsl `between_label`): a change spreads over the gap, it does not flip everywhere at once.
//  - A body's place is a function of the page's real time (`Moment.realS`) and of its seed alone: an animal walks its
//    group's timetable (walk-timetable.ts) on the real clock, so a hold, a run and a picture agree, and no animal
//    moves faster at a faster gear. The world's time (`Moment.worldS`) only says who exists: births and deaths show as
//    a fade in place over a second of real time. What loops in real time (a gait, the flow's signs, flames) runs on
//    `Moment.realS`, never on the world's time.
//  - A picture of a version reads two shares. What the version's generations hold (the land's table, the cover's table and
//    field, the wind: `Generations`) are the two frames the version was made of, so they stand at the version's own share
//    (`Moment.share`) whatever frame came since. What is turned live when a frame arrives (the flows and the floods) holds the
//    frames now, so it stands at `Moment.flowShare`: the version's share where no frame came since, else 0 (the latest frame
//    of the version, the frame before of the flows).
//  - A frame that an edit made, a new or opened world and a tape's frames are shown at once (`arrive`, blend false).
//
// The share goes from 0 at the frame before to 1 at the latest at an even pace over the time the world takes to the
// next frame at the gear asked (real time: a month; a faster gear: the time since the last frame came). The map is not
// drawn at every share the clock passes: it is drawn by the numbers at a few keyframes of the blend (`nextKey`: shares 1/n, 2/n
// ... 1, n chosen from what a whole draw costs, `setKeys`), each
// shown in over the last by an even fade of the picture, so the cost of a blend is that of n draws, and the steps
// between two keyframes are hidden by the fade. This is the one timer of every timed layer: a layer never asks for a
// redraw of its own. A frame that comes while the blend is under way waits till it is done (`whenDone`):
// the picture never jumps. A hold of the world (a stroke of a tool) brings the blend to its end in a short time (`hurry`).

import { REAL_WRAP_S } from './layout';
import { scene } from './scene-clock';

/** Seconds in a day: the world's time is in seconds. */
export const DAY_S = 86400;
/** A blend takes at least this long, ms (a world that steps faster than the page draws shows each frame this long),
 * this share of the time to the next frame at most (so it is done before that comes), and never more than `BLEND_MOST_MS`
 * (a month of real time). */
const BLEND_LEAST_MS = 220, BLEND_SHARE = 0.95, BLEND_MOST_MS = 10000;
/** No keyframe comes sooner than this after the last, ms: a blend shorter than this many times its keyframes has fewer. */
const KEY_LEAST_MS = 400;
/** A keyframe comes in over the last in no less than this, ms. */
export const FADE_LEAST_MS = 220;

/** The clock at one moment: how far the picture stands between the frame before (0) and the latest (1), the world's
 * time shown, s, the page's real time, s, and the same real time in ms (what the flow's signs and the flames slide by). */
/** A moment of the page: the share between the frames of a generation, the share between the frames the flows hold, the world's time shown, s, the real time (wrapped, and ms) it stands at, and the scene time (ms) the fire stands at (a plate is drawn of its version's). */
export interface Moment { share: number; flowShare: number; worldS: number; realS: number; ms: number; fireMs: number }

export class Between {
  /** How many frames arrived (`arrive`, `cut`): a timed layer turns its from and to states when it changes. */
  frames = 0;
  /** The world time of the frame before and of the latest, s. */
  private from = 0;
  private to = 0;
  /** The share at `since` (ms), and how fast it grows, a ms. */
  private start = 1;
  private since = 0;
  private pace = 0;
  /** When the last frame arrived, ms. */
  private arrived = -Infinity;
  /** The number of keyframes a blend has (`setKeys`), and the share the map draws now (a keyframe's, `show`; null: the
   * clock's own). */
  private keys = 1;
  private shown: number | null = null;
  private flowShown: number | null = null;
  /** The moment a test holds the page at (`hold`). */
  private held: Moment | null = null;
  /** Told when the pace of the blend changed (`retime`): the map looks again when its next keyframe is due. */
  paced: (() => void) | null = null;
  /** What waits for the blend to be done (`whenDone`) and its timer. */
  private waiting: (() => void) | null = null;
  private timer = 0;

  /** The share now, 0..1. */
  private grown(ms: number): number { return Math.min(1, this.start + (ms - this.since) * this.pace); }

  /** The clock now: the moment held for a test, else the present at the share the screen shows (`show`). */
  now(): Moment {
    if (this.held) return this.held;
    return this.moment(performance.now());
  }

  /** The clock now for the live layer (animals, flames: web/src/live-pass.ts) and for what moves in real time on a picture
   * held in tiles (the water's beat, beat.ts): the clock's own share, whatever keyframe the slow layer is drawn at, so what
   * moves never steps with the pictures. The moment held for a test holds it too. */
  live(): Moment {
    return this.held ?? this.moment(performance.now(), true);
  }

  private moment(ms: number, own = false): Moment {
    const grown = this.grown(ms), share = (own ? null : this.shown) ?? grown, flowShare = (own ? null : this.flowShown) ?? grown;
    return { share, flowShare, worldS: this.from + share * (this.to - this.from), realS: (ms / 1000) % REAL_WRAP_S, ms, fireMs: scene.of(ms) };
  }

  /** The moment at `share` of the frames of a generation and `flowShare` of those of the flows, at the real time now, its fire standing at the scene time `fireMs`: what a plate of a version is drawn at. */
  at(share: number, flowShare: number, fireMs: number): Moment {
    const ms = performance.now();
    return { share, flowShare, worldS: this.from + share * (this.to - this.from), realS: (ms / 1000) % REAL_WRAP_S, ms, fireMs };
  }

  /** For a test: hold the page at `share` between the last two frames and at real time `ms` (null: let it run). */
  hold(share: number | null, ms = 0): void {
    this.held = share === null ? null : { share, flowShare: share, worldS: this.from + share * (this.to - this.from), realS: (ms / 1000) % REAL_WRAP_S, ms, fireMs: scene.ms() };
  }

  /** Whether a test holds the page at a moment (`hold`). */
  isHeld(): boolean { return this.held !== null; }

  /** The map draws the keyframe at `share` of the frames of a generation and `flowShare` of those of the flows from now on (null: the clock's own share): all draws show it. */
  show(share: number | null, flowShare: number | null): void { this.shown = share; this.flowShown = flowShare; }

  /** The number of keyframes the blend under way and the next have: at least 1 (the latest frame alone, shown in over the
   * frame before by an even fade), as many as `n` where the blend is long enough (`KEY_LEAST_MS`). */
  setKeys(n: number): void { this.keys = Math.max(1, Math.floor(n)); }

  /** The time the blend under way takes whole, ms. */
  length(): number { return this.pace > 0 ? 1 / this.pace : 0; }

  /** The next keyframe to draw after the last drawn, at share `drawn` (its share, 1 where the blend is done): its share;
   * how long to wait, ms, till the map is to start drawing it (the time the keyframe before it is on the screen, the
   * clock's share being its share); and the time its picture takes to come in over the last's, ms, even to the time the
   * clock reaches its share (no less than `FADE_LEAST_MS`). A card that is late skips the keyframes the clock has
   * passed. Null where there is none: all are drawn. */
  nextKey(drawn: number): { share: number; wait: number; ms: number } | null {
    const ms = performance.now(), now = this.grown(ms);
    if (this.held || drawn >= 1) return null;
    const n = Math.max(1, Math.min(this.keys, Math.floor(this.length() / KEY_LEAST_MS)));
    const j = Math.min(n, Math.floor(Math.max(drawn, now) * n + 1e-6) + 1), share = j / n;
    const at = this.pace > 0 ? this.since + (share - this.start) / this.pace : ms, from = this.pace > 0 ? at - 1 / (n * this.pace) : ms;
    return { share, wait: Math.max(0, from - ms), ms: Math.max(at - Math.max(from, ms), FADE_LEAST_MS) };
  }

  /** Whether the blend is under way: the share is under 1 and nothing holds it. */
  running(): boolean { return !this.held && this.grown(performance.now()) < 1; }

  /** A frame of the world at world time `worldS` (s) arrived, and the next comes `gapMs` after it at the gear asked (ms;
   * Infinity: as long as since the last frame came, the pace of a gear above real time). `blend` false (an edit's frame, a
   * new or opened world, a tape's frame): it is shown at once. */
  arrive(worldS: number, gapMs: number, blend: boolean): void {
    const ms = performance.now(), lately = ms - this.arrived;
    this.arrived = ms;
    this.frames++;
    this.waiting = null;
    this.shown = null;
    clearTimeout(this.timer);
    if (!blend) { this.from = this.to = worldS; this.start = 1; this.since = ms; this.pace = 0; return; }
    this.from = this.to;
    this.to = worldS;
    this.start = 0;
    this.since = ms;
    this.pace = 1 / this.duration(Math.min(gapMs, lately));
  }

  /** The time a whole blend takes, ms, where the next frame comes `gapMs` after: no more than that, and no less than
   * `BLEND_LEAST_MS`. */
  private duration(gapMs: number): number {
    return Math.max(BLEND_LEAST_MS, BLEND_SHARE * Math.min(gapMs, BLEND_MOST_MS));
  }

  /** The gear changed to one whose next frame comes `gapMs` after the last (ms): the blend under way goes on from where it
   * stands at that pace. */
  retime(gapMs: number): void {
    const ms = performance.now();
    this.start = this.grown(ms);
    this.since = ms;
    this.arrived = ms;
    this.pace = 1 / this.duration(gapMs);
    this.paced?.();
  }

  /** A frame of the world at world time `worldS` (s) that comes in over the last in `ms`, whatever the speed: the frame
   * a flood's course was laid in, whose dead plants come in as a month's do, not at once. */
  fadeIn(worldS: number, ms: number): void {
    this.arrive(worldS, 0, true);
    this.pace = 1 / ms;
  }

  /** The world is held (a stroke of a tool begins): the blend under way is brought to its end in `ms` (no jump), and a frame
   * that comes after blends over as short a time. */
  hurry(ms: number): void {
    const now = performance.now(), start = this.grown(now);
    this.start = start;
    this.since = now;
    this.arrived = now;
    this.pace = start < 1 ? (1 - start) / Math.max(ms, 1) : 1 / BLEND_LEAST_MS;
    this.paced?.();
  }

  /** Run `then` once the blend under way is done (at once where none is); a frame that comes meanwhile takes its place. */
  whenDone(then: () => void): void {
    clearTimeout(this.timer);
    if (!this.running()) { this.waiting = null; then(); return; }
    this.waiting = then;
    this.timer = window.setTimeout(() => { const go = this.waiting; this.waiting = null; go?.(); }, Math.max(0, (1 - this.grown(performance.now())) / this.pace) + 1);
  }
}

/** The page's clock. */
export const between = new Between();
