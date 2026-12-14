// A swipe of the pointer as one throw (Flick, blow.ts): the last moments of a stroke's points give the way and the speed of the
// hand, and the speed gives how far things fly. A mouse's points come from the pointer's moves; a phone's from the thumb dragged
// on the big button (god-controls.ts), so the same hand makes the same throw on both.
import type { Point } from './stroke';

/** A point of a stroke: where the hand was (m on the ground, from the map's corner) at a time (ms). */
export type Beat = [number, number, number];

/** The last this many ms before the hand was let go tell the way and the speed of the swipe. */
export const SWIPE_WINDOW_MS = 150;
/** The hand's speed on the ground carries its throw for this long, s: a throw is this times the speed, m a second (the hand acts in the world, so the same swipe at any zoom is a different throw). */
export const HAND_CARRY_S = 0.2;
/** The least and the most a swipe throws, m (from a flick of the wrist to a swing of the arm). */
export const THROW_LEAST_M = 20, THROW_MOST_M = 400;

/** The swipe of the hand let go at `ms`, from its `beats` (oldest first): its way as a unit vector (east, south) and its speed in
 * m a second; null where the hand did not move in the last `SWIPE_WINDOW_MS`. */
export function swipeOf(beats: readonly Beat[], ms: number): { way: Point; speed: number } | null {
  const last = beats[beats.length - 1];
  const first = beats.find(b => ms - b[2] <= SWIPE_WINDOW_MS);
  if (!last || !first || last === first || ms - last[2] > SWIPE_WINDOW_MS) return null;
  const dx = last[0] - first[0], dy = last[1] - first[1], far = Math.hypot(dx, dy), s = (last[2] - first[2]) / 1000;
  return far > 0 && s > 0 ? { way: [dx / far, dy / far], speed: far / s } : null;
}

/** How far a swipe of `mPerS` m a second on the ground throws, m: `HAND_CARRY_S` times the speed, from `THROW_LEAST_M` to `THROW_MOST_M`. */
export function throwOf(mPerS: number): number {
  return Math.min(Math.max(HAND_CARRY_S * mPerS, THROW_LEAST_M), THROW_MOST_M);
}
