// Where a thing a flick throws lands and how it gets there: a scattered fan along the swipe, and a flat arc whose time in the air
// is the fall from its top under gravity. Places are m from the map's corner.
import type { Flight } from './blow-types';
import type { Point } from './stroke';

/** Gravity, m/s²: the flight's time is the fall from its apex. */
export const GRAVITY_M_S2 = 9.81;
/** A thing lands this share of the throw's reach at the nearest and at the farthest (a fan, not a line). */
export const REACH_SHARE: [number, number] = [0.55, 1];
/** A thing lands no farther than this many radians off the swipe's way, to either side. */
export const FAN_HALF_RAD = 0.22;
/** The apex of a flight is this share of its range (an arc of about 22 degrees), and a body turns this many times on the way
 * (an animal slowly; a tree, more: its root ball swings). */
export const APEX_SHARE = 0.1, TURNS_ANIMAL = 1.5, TURNS_TREE = 2;
/** The least apex, m: a short throw still leaves the ground. */
const APEX_LEAST_M = 2;

/** Where a thing at `from` (m) lands for a swipe going `way` (unit vector) that throws `reachM`, by two draws `near` and `side`
 * (each 0..1): `reachM` times a share of `REACH_SHARE`, turned up to `FAN_HALF_RAD` off `way`. A small body flies farther:
 * its reach is `lightness` (1: as the swipe throws) times that. */
export function landingOf(from: Point, way: Point, reachM: number, near: number, side: number, lightness = 1): Point {
  const turn = (2 * side - 1) * FAN_HALF_RAD, c = Math.cos(turn), s = Math.sin(turn);
  const d = reachM * lightness * (REACH_SHARE[0] + (REACH_SHARE[1] - REACH_SHARE[0]) * near);
  return [from[0] + d * (way[0] * c - way[1] * s), from[1] + d * (way[0] * s + way[1] * c)];
}

/** The flight from `from` to `to` (m), leaving at `t0` (real s), turning `turns` times: its apex a share of its range
 * (`APEX_SHARE`, at least `APEX_LEAST_M`), its time the there-and-back of a fall from the apex. */
export function flightOf(from: Point, to: Point, t0: number, turns: number): Flight {
  const range = Math.hypot(to[0] - from[0], to[1] - from[1]), apexM = Math.max(APEX_SHARE * range, APEX_LEAST_M);
  return { x0: from[0], y0: from[1], x1: to[0], y1: to[1], t0, seconds: 2 * Math.sqrt((2 * apexM) / GRAVITY_M_S2), apexM, turns };
}

/** How much farther than the swipe's reach a body of `lenM` m flies: a rabbit a little, a cow a little less (the same
 * blow, less mass to push), between `LIGHTNESS[0]` and `LIGHTNESS[1]`; a body of `LIGHTNESS_REF_M` m flies as thrown. */
export const LIGHTNESS: [number, number] = [0.8, 1.15], LIGHTNESS_REF_M = 1.8;
export const lightnessOf = (lenM: number): number => Math.min(Math.max(Math.sqrt(LIGHTNESS_REF_M / Math.max(lenM, 0.05)), LIGHTNESS[0]), LIGHTNESS[1]);
