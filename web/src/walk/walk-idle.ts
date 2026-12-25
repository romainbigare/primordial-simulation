// How a body that stands about goes on: it wanders near its place in short steps with pauses between (a standing member of a resting
// herd, a grazer on its ground before the group's creep begins). The wander is cut into slots of `WANDER_SLOT_S` s. Each slot starts at a
// point and ends at the next; the points are a smooth random field of the slot's number (value noise), held to a disc about the place,
// and the field is drawn to nothing at the stand's two ends, so the body leaves its place and comes back to it with no jump. A slot's
// point is a function of the seed and the slot alone, so any moment can be asked at once and a picture is the same every time. It is
// the one place that builds a wander (walk-group.ts reads it).
import { unit } from '../seed';
import { wholeStrideM } from './walk-gait';
import type { V2 } from './walk-types';

/** How long a slot of a wander is, s: a body stands or steps for this long, then starts the next. */
export const WANDER_SLOT_S = 24;
/** The share of a slot a body stands before it steps (least, most; a draw between), and the share of it a step takes at most. */
const PAUSE_SHARE = [0.2, 0.55], STEP_SHARE_MOST = 0.45;
/** How far on the noise one slot goes, in cells of its lattice (a smaller step: a slower wander, its points nearer each other). */
const NOISE_STEP = 0.8;
/** The slots over which the wander grows from the place and returns to it. */
const RAMP_SLOTS = 2;
/** A step shorter than this many hip heights is no step (a stride that short is a shuffle of the legs): the body glides to the next point standing. */
const STEP_LEAST_HIPS = 0.3;
/** The share of the distance kept that a wander moves away to (neighbours' own wander is not where this reads it), and the passes of the move. */
export const KEEP_MARGIN = 1.3;
/** The passes of that move. */
const PUSH_PASSES = 2;
/** How many slots back a body looks for the last step whose way it still faces. */
const FACE_LOOKBACK = 4;
/** The stream of draws a wander reads (seed.ts), and what the draws of a member and of a bout are mixed by. */
const WANDER_STREAM = 210, MIX_MEMBER = 0x9e3779b1, MIX_BOUT = 0x85ebca77;

/** A neighbour a wander keeps clear of: where it is at a time, m, and whether it stays where it is (a lying body gives no way, so the whole of the gap is
 * the wanderer's; two that wander share it). */
export interface Neighbour { at(t: number): V2; stays: boolean }

/** What a wander is: where its place is, from when to when, and the draws of whose it is (`salt` tells a body's bouts apart). */
export interface Wander {
  place: V2; t0: number; t1: number; seed: number; salt: number;
  /** The radius of the disc it keeps to, m; the speed it steps at, m/s (it goes no slower than its slot allows); the heading it faces when it has no step; the hip's height, m. */
  rangeM: number; paceMs: number; heading: number; hipM: number;
  /** The neighbours it keeps `keepM` m clear of (a body's personal distance), at the time of each slot's point. */
  keepM: number; crowd: Neighbour[];
}
/** The stretch of a wander that holds a time: from `p0` at `t0` at velocity `v` to `t1`; `walks` where it steps (legs go round), `stride` its stride, m. */
export interface WanderLeg { p0: V2; v: V2; t0: number; t1: number; heading: number; walks: boolean; stride: number }

const blend = (a: number, b: number, x: number): number => a + (b - a) * x;
const cubic = (x: number): number => x * x * (3 - 2 * x);

/** The noise (-1..1 each way) at lattice point `j` for axis `axis` of the field of `seed` and `salt`. */
const lattice = (seed: number, salt: number, j: number, axis: number): number => 2 * unit(seed ^ Math.imul(salt, MIX_BOUT), j, WANDER_STREAM + axis) - 1;

/** The smooth random field a body strays by, `at` cells along it: a point of the unit disc, a function of the seed, the salt and `at` alone. */
export function driftAt(seed: number, salt: number, at: number): V2 {
  const j = Math.floor(at), e = cubic(at - j);
  let [x, y] = [blend(lattice(seed, salt, j, 0), lattice(seed, salt, j + 1, 0), e), blend(lattice(seed, salt, j, 1), lattice(seed, salt, j + 1, 1), e)];
  const long = Math.hypot(x, y);
  if (long > 1) { x /= long; y /= long; }
  return [x, y];
}

/** How far the body at `p` moves away from a neighbour at `q` to keep `keepM` m clear: the whole of what the gap lacks where the neighbour
 * stays, half of it where the neighbour moves aside too. */
export function shove(p: V2, q: V2, keepM: number, stays: boolean): V2 {
  const dx = p[0] - q[0], dy = p[1] - q[1], d = Math.hypot(dx, dy), gap = (keepM - d) * (stays ? 1 : 0.5);
  if (gap <= 0) return [0, 0];
  return d > 1e-6 ? [(gap * dx) / d, (gap * dy) / d] : [gap, 0];
}

/** Slot point `k` of `n` slots, m: the place at the ends, else the place and the noise there (held to the disc), by `free` where the ground there is open to the body. */
function pointOf(w: Wander, k: number, n: number, free: (x: number, y: number) => boolean): V2 {
  const ramp = cubic(Math.min(1, k / RAMP_SLOTS, (n - k) / RAMP_SLOTS)), [x, y] = driftAt(w.seed, w.salt, k * NOISE_STEP);
  let [px, py] = [x * w.rangeM, y * w.rangeM];
  if (ramp > 0 && w.crowd.length > 0) {
    // (Moved from each neighbour that stands nearer than the distance kept, as far as the gap lacks, or half of it where the neighbour moves aside too; then
    // again from where that left it, as the neighbours push each other about. The neighbours are where their own wander puts them, not where theirs is moved to.)
    const t = w.t0 + k * WANDER_SLOT_S, keep = KEEP_MARGIN * w.keepM;
    for (let pass = 0; pass < PUSH_PASSES; pass++) {
      for (const nb of w.crowd) {
        const [ax, ay] = shove([w.place[0] + px * ramp, w.place[1] + py * ramp], nb.at(t), keep, nb.stays);
        px += ax / ramp; py += ay / ramp;
      }
    }
  }
  const p: V2 = [w.place[0] + px * ramp, w.place[1] + py * ramp];
  return ramp > 0 && free(p[0], p[1]) ? p : w.place;
}

/** The way a body faces in slot `k`, before its step there: the way of the last step in the `FACE_LOOKBACK` slots before it (else its own heading). */
function facing(w: Wander, k: number, n: number, free: (x: number, y: number) => boolean): number {
  for (let j = k - 1; j >= Math.max(k - FACE_LOOKBACK, 0); j--) {
    const [a, b] = [pointOf(w, j, n, free), pointOf(w, j + 1, n, free)];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) >= STEP_LEAST_HIPS * w.hipM) return Math.atan2(b[1] - a[1], b[0] - a[0]);
  }
  return w.heading;
}

/** The stretch of wander `w` that holds `t`. */
export function wanderAt(w: Wander, t: number, free: (x: number, y: number) => boolean): WanderLeg {
  const n = Math.floor((w.t1 - w.t0) / WANDER_SLOT_S), still = (t0: number): WanderLeg => ({ p0: w.place, v: [0, 0], t0, t1: w.t1, heading: w.heading, walks: false, stride: 0 });
  if (n < 2 * RAMP_SLOTS) return still(w.t0);
  const k = Math.min(Math.max(Math.floor((t - w.t0) / WANDER_SLOT_S), 0), n), s0 = w.t0 + k * WANDER_SLOT_S;
  if (k >= n) return still(s0);
  const a = pointOf(w, k, n, free), b = pointOf(w, k + 1, n, free), dist = Math.hypot(b[0] - a[0], b[1] - a[1]), s1 = s0 + WANDER_SLOT_S, before = facing(w, k, n, free);
  if (dist < STEP_LEAST_HIPS * w.hipM || w.paceMs <= 0) return { p0: a, v: [(b[0] - a[0]) / WANDER_SLOT_S, (b[1] - a[1]) / WANDER_SLOT_S], t0: s0, t1: s1, heading: before, walks: false, stride: 0 };
  const heading = Math.atan2(b[1] - a[1], b[0] - a[0]), pause = WANDER_SLOT_S * blend(PAUSE_SHARE[0], PAUSE_SHARE[1], unit(w.seed ^ Math.imul(w.salt, MIX_MEMBER), k, WANDER_STREAM + 2));
  const stepS = Math.min(dist / w.paceMs, WANDER_SLOT_S * STEP_SHARE_MOST), at = s0 + pause, end = at + stepS;
  if (t < at) return { p0: a, v: [0, 0], t0: s0, t1: at, heading: before, walks: false, stride: 0 };
  if (t >= end) return { p0: b, v: [0, 0], t0: end, t1: s1, heading, walks: false, stride: 0 };
  return { p0: a, v: [(b[0] - a[0]) / stepS, (b[1] - a[1]) / stepS], t0: at, t1: end, heading, walks: true, stride: wholeStrideM(dist, w.hipM, dist / stepS) };
}

/** The mix of a member's rank into a wander's draws (so no two members wander alike). */
export const memberSalt = (rank: number, bout: number): number => Math.imul(rank + 1, MIX_MEMBER) ^ Math.imul(bout, MIX_BOUT);
