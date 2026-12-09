// Ways over the ground and a body's progress along one (the walk's scenes, walk-chase.ts): a way is a polyline of straight
// stretches, each with the share of a body's speed the ground lets it keep (wading, a climb: walk-types.ts `Nav.speedShare`); a
// body's progress along it is a list of pieces of constant speed, which are cut into legs (walk-types.ts `MotionKey`'s straight
// stretches). A body's speed along a way is its top speed times the ground's share times a ramp (`Ramp`), so it never goes above its
// gait.
import type { Body, Nav, Pose, V2 } from './walk-types';

/** A straight stretch of a body's way: from `p0` at real time `t0` it goes at velocity `v` until `t1`. */
export interface Leg { p0: V2; v: V2; t0: number; t1: number; heading: number; pose: Pose }
/** A way: its points, the length along it at each, the share of speed a body keeps on each stretch, and its length. */
export interface Route { points: V2[]; at: number[]; share: number[]; length: number }
/** A piece of a body's progress along a way: over real times `t0`..`t1` it goes at `speed` m/s along the way, from length `a0`. */
export interface Piece { t0: number; t1: number; a0: number; speed: number }
/** How a body's speed builds up: [seconds from the start under which, the share of its top speed it keeps] in order, the last for ever. */
export type Ramp = [number, number][];

/** A body that goes at its top speed at once. */
export const STEADY: Ramp = [[Infinity, 1]];
/** The ground along a stretch is looked at every this many metres, and a body keeps at least this share of its speed (a stretch the
 * nav allows is never a standstill). */
const SAMPLE_M = 10, SHARE_FLOOR = 0.05;

/** The distance between two points, m. */
export const apart = (a: V2, b: V2) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** The way through `points` for `body` over `nav`: the least share of its speed the ground keeps along each stretch. */
export function routeOf(points: V2[], body: Body, nav: Nav): Route {
  const at = [0], share: number[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], len = apart(a, b), n = Math.max(1, Math.ceil(len / SAMPLE_M)), heading = Math.atan2(b[1] - a[1], b[0] - a[0]);
    let least = 1;
    for (let k = 0; k <= n; k++) least = Math.min(least, nav.speedShare(body, a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n, heading));
    share.push(Math.max(least, SHARE_FLOOR));
    at.push(at[i - 1] + len);
  }
  return { points, at, share, length: at[at.length - 1] };
}

/** The stretch of way `r` that holds length `a` (the last where `a` is at its end). */
function stretchAt(r: Route, a: number): number {
  let k = 0;
  while (k < r.share.length - 1 && r.at[k + 1] <= a) k++;
  return k;
}

/** The point of way `r` at length `a` along it (clamped to its ends). */
export function pointAt(r: Route, a: number): V2 {
  if (r.share.length === 0) return r.points[0];
  const k = stretchAt(r, Math.min(Math.max(a, 0), r.length)), f = (Math.min(Math.max(a, 0), r.length) - r.at[k]) / Math.max(r.at[k + 1] - r.at[k], 1e-9);
  return [r.points[k][0] + (r.points[k + 1][0] - r.points[k][0]) * f, r.points[k][1] + (r.points[k + 1][1] - r.points[k][1]) * f];
}

/** The heading of way `r` at length `a`, radians (0 east, π/2 south). */
export function headingAt(r: Route, a: number): number {
  if (r.share.length === 0) return 0;
  const k = stretchAt(r, Math.min(Math.max(a, 0), r.length));
  return Math.atan2(r.points[k + 1][1] - r.points[k][1], r.points[k + 1][0] - r.points[k][0]);
}

/** The time a body of top speed `top` takes to go all of way `r`, s. */
export function timeAlong(r: Route, top: number): number {
  return r.share.reduce((s, share, k) => s + (r.at[k + 1] - r.at[k]) / (top * share), 0);
}

/** A body's progress along way `r` from real time `t0` and length `a0`, at top speed `top` and the ramp `ramp`, until it has gone to
 * length `stopAt` or the time is `stopS`: the pieces of constant speed (cut at each point of the way and each change of the ramp). */
export function advance(r: Route, top: number, ramp: Ramp, t0: number, a0: number, stopAt = r.length, stopS = Infinity): Piece[] {
  const out: Piece[] = [];
  let t = t0, a = a0;
  while (a < Math.min(stopAt, r.length) - 1e-9 && t < stopS - 1e-9) {
    const k = stretchAt(r, a), since = t - t0, step = ramp.findIndex(([until]) => since < until - 1e-12), speed = top * r.share[k] * ramp[step][1];
    if (speed <= 0) break;
    const dt = Math.min((Math.min(r.at[k + 1], stopAt) - a) / speed, ramp[step][0] - since, stopS - t);
    out.push({ t0: t, t1: t + dt, a0: a, speed });
    a += speed * dt;
    t += dt;
  }
  return out;
}

/** The length along its way a body is at real time `t`, its pieces being `pieces` (it stands at `start` before them and at their end after). */
export function arcAt(pieces: Piece[], t: number, start: number): number {
  let a = start;
  for (const p of pieces) {
    if (t <= p.t0) return a;
    a = p.a0 + p.speed * (Math.min(t, p.t1) - p.t0);
    if (t < p.t1) return a;
  }
  return a;
}

/** The legs of the pieces `pieces` of way `r`, in pose `pose`. */
export function legsOf(r: Route, pieces: Piece[], pose: Pose): Leg[] {
  return pieces.map(p => {
    const k = stretchAt(r, p.a0), len = Math.max(r.at[k + 1] - r.at[k], 1e-9), dx = (r.points[k + 1][0] - r.points[k][0]) / len, dy = (r.points[k + 1][1] - r.points[k][1]) / len;
    return { p0: pointAt(r, p.a0), v: [dx * p.speed, dy * p.speed] as V2, t0: p.t0, t1: p.t1, heading: Math.atan2(dy, dx), pose };
  });
}

/** Where a leg stands at real time `t` (held at its ends). */
export function legPlace(l: Leg, t: number): V2 {
  const s = Math.min(Math.max(t, l.t0), l.t1) - l.t0;
  return [l.p0[0] + l.v[0] * s, l.p0[1] + l.v[1] * s];
}
