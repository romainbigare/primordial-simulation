// Where a kill ends (walk-chase.ts): how the caught prey falls, and where those that eat it stand. A caught body is thrown by its own speed: a short flat
// flight on along its way (`Flight`, as a body a blow throws), in which it slews broadside, rolled on its side. An eater stands with its muzzle, head down
// as its sprite has it, at the outline of the body lying there, and faces it; the eater that killed at the side its way came from.
import type { V2 } from './walk-types';
import { GRAVITY } from '../layout';
import { Route, pointAt } from './walk-route';

declare const ANIMALS: { entries: { muzzle: number; muzzleUp: number; flank: number; lift: number }[] };

/** The prey as it is caught: it flies from `from` to where it lies (m) in `seconds` real s from the real time `atS`, `apexM` m high at most, turning `turns`
 * of a turn to the way it lies, `heading` (radians, 0 = east, clockwise toward south), its animal and length; the hunter leaves it at `leftS`. */
export interface Fallen { from: V2; x: number; y: number; heading: number; turns: number; apexM: number; seconds: number; ent: number; len: number; atS: number; leftS: number }

/** A caught body takes this long to come to rest, real s: it sheds its speed evenly, so it goes on half as far as at that speed. */
export const CAUGHT_S = 0.4;
/** The animals' sprites are seen from the south at 35 degrees down (web/textures/bake/sprite.html `DOWN`): a length that runs north and south shows by
 * the sine of that, while the map's ground does not. So one body stands this share as far north or south of another as east or west, to look as near. */
export const VIEW_SOUTH = Math.sin(35 * Math.PI / 180);
/** The sprites face eight ways: a step between two, radians. */
const STEP = Math.PI / 4;
/** The sides of a body the eaters take, radians from the side the killer's way came from: that side, the other flank, the head and the rump, the corners. */
const EATER_SIDES = [0, Math.PI, Math.PI / 2, -Math.PI / 2, 3 * Math.PI / 4, -3 * Math.PI / 4, Math.PI / 4];
/** The most eaters about one body besides the killer: the sides left. */
export const PACK_MOST = EATER_SIDES.length - 1;

/** The fall of the prey (animal `ent`, `len` m long) caught at `at` m along way `r`, running at `speed` m/s the way `run` (radians): `side` (1 or -1) is the
 * flank it rolls on to; it is caught at real time `atS`, and left at `leftS`. */
export function fallOf(r: Route, at: number, speed: number, run: number, side: number, of: { ent: number; len: number; atS: number; leftS: number }): Fallen {
  const from = pointAt(r, at), to = pointAt(r, Math.min(at + speed * CAUGHT_S / 2, r.length));
  return { from, x: to[0], y: to[1], heading: Math.round(run / STEP) * STEP + side * Math.PI / 2, turns: side / 4, apexM: GRAVITY * CAUGHT_S * CAUGHT_S / 8, seconds: CAUGHT_S, ...of };
}

/** Where eater `i` (0: the killer), of animal `ent`, `len` m long, stands at the fallen body `f`, and the way it faces. */
export function eaterPlace(f: Fallen, i: number, ent: number, len: number): { at: V2; heading: number } {
  // (The body lies broadside to the way it was run down: a quarter turn back from the way it faces is the side the killer's way came from.)
  const from = f.heading - Math.sign(f.turns) * Math.PI / 2 + Math.PI + EATER_SIDES[i];
  const along = Math.cos(from - f.heading) / (f.len / 2), across = Math.sin(from - f.heading) / (ANIMALS.entries[f.ent].flank * f.len);
  const eater = ANIMALS.entries[ent], d = 1 / Math.hypot(along, across) + eater.muzzle * len;
  // (The sprites draw both over their feet: the eater stands as far south as its muzzle is drawn above the body's middle, so the two meet.)
  const south = eater.muzzleUp * len - ANIMALS.entries[f.ent].lift * f.len;
  return { at: [f.x + d * Math.cos(from), f.y + d * Math.sin(from) * VIEW_SOUTH + south], heading: from + Math.PI };
}
