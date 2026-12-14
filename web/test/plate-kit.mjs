// What the plate tests share: the plate modules as the page holds them, and a ground like the core's (`depths` of
// view/src/ground/mod.rs) for a map of `size` squares across.
import { plain } from './kit.mjs';

const NAMES = ['layout', 'ground-types', 'plate-grid', 'camera-motion', 'plate-choice', 'plate-rank', 'plate-store', 'plate-queue', 'job-budget', 'map-season'];
export const P = new Function(`${NAMES.map(plain).join('\n')}\nreturn { keyOf, squaresOf, across, PLATE_PX, PLATE_SIDE, PLATE_SOFTEST_PX, MIX_BAND, BASE_DEPTHS, gridOf, squaresOfPlate, texelM, parentOf, isBase, groundUnder, levelsAt, cellsInView, choose, copiesOf, screenAt, cover, cellRect, areaOf, activeOf, feathered, FEATHER, plateInView, rankOf, rankKeyOf, rankNumber, compareKeys, wantedPlates, squaresRank, thenScreen, sweptScreen, CameraMotion, fastZoom, LOOKAHEAD_MS, MOTION_WINDOW_MS, SOFT_LEVELS, PlateStore, wants, inHand, JobBudget, oldestWithin, queueFor, groundWanted, grownScreen, planOld, mirrorOf, mirrorHeld, dueNext, strays, sourcesOf, rootPlates };`)();

/** The plate of `depth` (not finer than `p`) that holds `p`. */
P.ancestorAt = (p, depth) => ({ depth, x: p.x >> (p.depth - depth), y: p.y >> (p.depth - depth) });

/** The ground of an island of `size` x `size` squares of 2 km: tiles of 256 texels, the square depth 0, the finest tiles of
 * 1 m texels (a tile of 256 squares at depth 0). */
export function worldOf(size, groundStep = 0, mostPxPerSquare = 80 * 2000 * 2) {
  const whole = Math.floor(Math.log2(256 / size)), meta = { size: 256, gutter: 1, depths: [whole, 11] };
  const map = { w: size, h: size, cell_m: 2000, square_depth: 0 };
  return P.gridOf(meta, map, mostPxPerSquare, groundStep);
}
/** A screen of a camera that shows the squares from (`x`, `y`) at `s` css px a square. */
export const screenOf = (x, y, s, w = 390, h = 844, dpr = 2) => ({ cam: { s, ox: -x * s, oy: -y * s }, then: { s, ox: -x * s, oy: -y * s }, w, h, dpr, copies: [-x * s], wrap: false });
