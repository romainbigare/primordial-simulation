// A swipe of the pointer as one throw (Flick, blow.ts): the last moments of a stroke's points give the way and the speed of the
// hand, and the speed gives how far things fly. A mouse's points come from the pointer's moves; a phone's from the thumb dragged
// on the big button (god-controls.ts), so the same hand makes the same throw on both.
import type { Point } from './stroke';

/** A point of a stroke: where the hand was (any one unit of length) at a time (ms). */
export type Beat = [number, number, number];

/** The last this many ms before the hand was let go tell the way and the speed of the swipe. */
export const SWIPE_WINDOW_MS = 150;
/** A swipe slower than this, css px a second, is none (the hand only moved); one at or over `SWIPE_MOST_PX_S` throws the farthest. */
export const SWIPE_LEAST_PX_S = 250, SWIPE_MOST_PX_S = 2400;
/** The least and the most a swipe throws, m (the owner's range: from a flick of the wrist to a swing of the arm). */
export const THROW_LEAST_M = 80, THROW_MOST_M = 400;

/** The swipe of the hand let go at `ms`, from its `beats` (oldest first): its way as a unit vector (east, south) and its speed in
 * the unit of the beats a second; null where the hand did not move in the last `SWIPE_WINDOW_MS`. */
export function swipeOf(beats: readonly Beat[], ms: number): { way: Point; speed: number } | null {
  const last = beats[beats.length - 1];
  const first = beats.find(b => ms - b[2] <= SWIPE_WINDOW_MS);
  if (!last || !first || last === first || ms - last[2] > SWIPE_WINDOW_MS) return null;
  const dx = last[0] - first[0], dy = last[1] - first[1], far = Math.hypot(dx, dy), s = (last[2] - first[2]) / 1000;
  return far > 0 && s > 0 ? { way: [dx / far, dy / far], speed: far / s } : null;
}

/** How far a swipe of `pxPerS` css px a second throws, m: `THROW_LEAST_M` at `SWIPE_LEAST_PX_S`, `THROW_MOST_M` from
 * `SWIPE_MOST_PX_S`, evenly between. */
export function throwOf(pxPerS: number): number {
  const u = Math.min(Math.max((pxPerS - SWIPE_LEAST_PX_S) / (SWIPE_MOST_PX_S - SWIPE_LEAST_PX_S), 0), 1);
  return THROW_LEAST_M + (THROW_MOST_M - THROW_LEAST_M) * u;
}
