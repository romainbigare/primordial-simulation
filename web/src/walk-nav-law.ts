// The laws of a body on the ground it walks: its footing in a current, the cost of a climb, the cover it pushes through and the
// trampling that clears it (walk-nav.ts reads them).
import type { Body, V2 } from './walk-types';

/** Gravity, m/s². */
export const G = 9.81;
/** The density of the liquid, kg/m³ (the key liquid, water), and of an animal's body (a little over water's: most float
 * with their lungs full and sink with them empty). */
export const LIQUID_KG_M3 = 1000, BODY_KG_M3 = 1050;
/** The drag coefficient of a body's legs and trunk in a current, over their cross-section (Hoerner 1965, a cylinder at the
 * Reynolds numbers of a stream, 1.0 to 1.2). */
export const DRAG_CD = 1.1;
/** The friction of a hoof or a pad on a wet stony bed (0.3 to 0.6: Abt and others 1989 find a person's footing against a
 * current gives way near the same). */
export const BED_FRICTION = 0.5;
/** The share of its length a body is wide across (its chest and legs against a current), 0.25: a horse's or a cow's
 * girth over its length. */
export const WIDTH_SHARE = 0.25;
/** A stride's length over the body's length (an animal's walking stride is 0.7 to 1.1 of its length). */
export const STRIDE_SHARE = 0.9;
/** The share of a climb's work the body turns into height (the muscle's efficiency in climbing, 0.25: Margaria 1976;
 * Minetti and others 2002). */
export const CLIMB_EFFICIENCY = 0.25;
/** The most power a body can work at over its rest, 10 (maximal aerobic power over basal in mammals, Taylor and others
 * 1981, from memory: the core holds no scope of its own). */
export const AEROBIC_SCOPE = 10;
/** The work of a metre through standing cover over the work of a metre on hard level ground: through heavy brush 1.5 (Soule
 * and Goldman 1972; Pandolf and others 1977: dirt road 1.1, light brush 1.2, heavy brush 1.5, from memory, for a walking person),
 * which a closed undergrowth takes as its share of the ground it closes. */
export const BRUSH_FACTOR = 1.5;
/** The passes a year at which trampling has taken all but 1/e of a cover (Cole 1995: of an undergrowth, cover is gone at 200 to
 * 500 passes a year, from memory; Cole and Bayfield 1993 give the same order for the plants that bear it least). */
export const CLEARED_PASSES = 200;
/** The share of an undergrowth that `passes` passes a year take away (it is beaten bare: e^-(passes / `CLEARED_PASSES`) is left). */
export const beatenShare = (passes: number): number => 1 - Math.exp(-passes / CLEARED_PASSES);
/** The passes a year that beat away `share` of an undergrowth (`beatenShare`'s inverse). */
export const passesToBeat = (share: number): number => -CLEARED_PASSES * Math.log(1 - share);
/** The width of a body's trail, m: the width of its chest and legs, `WIDTH_SHARE` of its length. */
export const bodyWidthM = (b: Pick<Body, 'lengthM'>): number => WIDTH_SHARE * b.lengthM;

/** The liquid over a point: its depth, m, its current's speed, m/s, and its width, m (infinite: a pond's or a flood's). */
export interface Liquid { depth: number; speed: number; width: number }
/** A channel as the frame's flow makes it: its water's width and mean depth, m, and its current's speed, m/s. */
export interface River { width: number; depth: number; speed: number }
export const DRY: Liquid = { depth: 0, speed: 0, width: Infinity };

/** The energy a walking person spends a metre of path over the gradient `i` (rise over run, signed), J per kg and m (Minetti and
 * others 2002, fitted over gradients of -0.45 to 0.45): the coefficients of 1, i, i², i³, i⁴ and i⁵. It is 2.5 on the level, least
 * a little downhill, and climbs faster than the rise, so a long climb costs less taken across the slope than straight up. */
export const MINETTI = [2.5, 19.6, 51.9, -76.8, -58.7, 280.5];
/** The gradients the fit holds for; steeper ground costs as the fit's end does for each metre of rise. */
export const MINETTI_MOST = 0.45;
/** The work of a metre of walking on ground rising `slope` (rise over run, of the way's direction, signed) over its work on the
 * level: it chooses the ways (the speed is `climbShare`'s). Every body has the person's ratio: the fit holds no other. */
export function climbRatio(slope: number): number {
  const i = Math.min(Math.max(slope, -MINETTI_MOST), MINETTI_MOST), cost = MINETTI.reduceRight((sum, c) => sum * i + c, 0);
  return (cost * Math.max(Math.abs(slope) / MINETTI_MOST, 1)) / MINETTI[0];
}

/** The share of its speed the body keeps in `liquid` (0: a wall). */
export function liquidShare(b: Body, liquid: Liquid): number {
  if (liquid.depth <= 0 || liquid.width < STRIDE_SHARE * b.lengthM) return 1;
  if (liquid.depth > b.standM) return 0;
  const wet = Math.min(liquid.depth / b.standM, 1);
  // The current's push on its legs against its footing: the drag on the part under the liquid, over the friction of its
  // weight less the liquid's buoyancy.
  const drag = 0.5 * LIQUID_KG_M3 * liquid.speed ** 2 * DRAG_CD * liquid.depth * WIDTH_SHARE * b.lengthM;
  const hold = BED_FRICTION * b.kg * G * (1 - (LIQUID_KG_M3 / BODY_KG_M3) * wet);
  return drag > hold ? 0 : 1 - wet;
}

/** A node of a way's search, a texel of the box: its height and the share of its speed the body keeps in the liquid over it
 * (0: a wall). */
export interface Node { h: number; share: number }
/** The nodes of a search (`gridOf`): its cells, `bw` across and `bh` down, `node` m a side, from node (`x0`, `y0`) of the map's
 * lattice of that side; the middle of a node, its texel read, the node a point lies in, and its cost (`texelCost`) with the
 * wear of the search. */
export interface Grid {
  x0: number; y0: number; bw: number; bh: number; size: number; node: number;
  centre(n: number): V2; read(n: number): Texel; at(p: V2): number; nodeCost(n: number): number;
}
/** A texel of a way's search: its node, and the cover over it: the trees' canopy and the undergrowth, shares of the ground
 * closed, 0..1 (where trails show most: a body pushes through cover; a worn trail is bare of it). */
export interface Texel extends Node { canopy: number; under: number; wear: number }

