// The one clock of the live layer: real seconds wrapped at `LIVE_WRAP_S`, in a 32-bit float on the GPU, which takes the
// difference of two times modulo the wrap (shaders/lib/live_time.wgsl `live_ago`). A time and now must lie within half a wrap
// of each other for the difference to be right, so a key is made with its times within `NEAR_S` of now and is told again when
// `dueS` comes. No epoch is moved, so nothing is written again all at once.
import { REAL_WRAP_S } from './layout';

/** The real seconds the live clock wraps at (the number the shaders wrap at: layout.rs `REAL_WRAP_S`). */
export const LIVE_WRAP_S = REAL_WRAP_S;

/** How far from now, s, the times of a key made now may lie: a quarter wrap, so they stay unambiguous for as long as the key lasts
 * before it is made again. */
const NEAR_S = LIVE_WRAP_S / 4;

/** The wrapped seconds of the real time `ms` (the clock the GPU reads). */
export function liveS(realMs: number): number {
  const s = (realMs / 1000) % LIVE_WRAP_S;
  return s < 0 ? s + LIVE_WRAP_S : s;
}

/** The wrapped time `a` less the wrapped time `b`, s, in `[-LIVE_WRAP_S / 2, LIVE_WRAP_S / 2)` (shaders/lib/live_time.wgsl `live_ago`). */
export function liveDiff(a: number, b: number): number {
  const d = a - b;
  return d - LIVE_WRAP_S * Math.round(d / LIVE_WRAP_S);
}

/** A key that runs from the real time `t0` to `t1`, s (not wrapped), made at the real time `nowS`: its times for the GPU (wrapped, and
 * cut to lie within `NEAR_S` of now), and the real time `dueS` it is to be made again by. A key that is cut at its start
 * (`liveDiff(t0 clipped, t0)` is not 0) is moved on by the caller to its place at the clipped start; a key cut at its end stands
 * at that end if it is not made again by `dueS`. A key whole in the window is made again at its end. */
export function clipKey(t0: number, t1: number, nowS: number): { t0: number; t1: number; dueS: number } {
  const from = Math.min(Math.max(t0, nowS - NEAR_S), nowS + NEAR_S), to = Math.min(Math.max(t1, from), nowS + NEAR_S);
  const ahead = t1 > to ? to - NEAR_S / 2 : t1;
  const unambiguous = from + LIVE_WRAP_S / 2 - NEAR_S / 2;
  return { t0: liveS(from * 1000), t1: liveS(to * 1000), dueS: Math.max(Math.min(ahead, unambiguous), nowS) };
}
