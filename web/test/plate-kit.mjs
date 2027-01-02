// What the plate tests share: the plate modules as the page holds them, and a ground like the core's (`depths` of
// view/src/ground/mod.rs) for a map of `size` squares across.
import { plain } from './kit.mjs';

const NAMES = ['layout', 'ground-types', 'plate-grid', 'camera-motion', 'plate-choice', 'plate-clipmap', 'plate-focus', 'plate-rank', 'plate-part', 'plate-store', 'plate-sources', 'plate-queue', 'job-budget', 'map-season', 'plate-budget'];
export const P = new Function(`${NAMES.map(plain).join('\n')}\nreturn { orderSources, versionWantsFrame, keyOf, squaresOf, across, PLATE_PX, PLATE_SIDE, PLATE_SOFTEST_PX, FINAL_TEXEL_PX, ZOOM_BAND, BASE_DEPTHS, gridOf, resizeGrid, squaresOfPlate, texelM, plateRect, groundRect, groundTiles, overlaps, GROUP_GROUND_REACH_M, GROUP_GROUND_UNTIL_M, parentOf, ancestorAt, isBase, groundUnder, levelsAt, cellsInView, choose, copiesOf, screenAt, cover, softness, cellRect, areaOf, sourceOf, windowOf, Focus, FOCUS_MS, STEP_CAP_MS, FIELD_SUB, PLATE_CHAIN, levelAt, chainOf, drawCells, contributingSlots, readsOf, fieldReads, plateInView, immediatePlate, rankOf, rankKeyOf, rankNumber, compareKeys, wantedPlates, squaresRank, thenScreen, sweptScreen, CameraMotion, fastZoom, LOOKAHEAD_MS, MOTION_WINDOW_MS, SOFT_LEVELS, PlateClipmap, PlateStore, platePart, PART_MARGIN, cutSquares, joinSquares, wants, inHand, JobBudget, framesFirst, queueFor, groundWanted, grownScreen, planOld, slotsFor, WATER_LAYERS, LAYERS_TOUCH, LAYERS_POINTER, mirrorMost, baseCount, mirrorOf, mirrorHeld, sharedSlot, MONTH_WAIT_MS, monthTurn, dueNext, strays, rootPlates, placeMirror };`)();

/** The ground of an island of `size` x `size` squares of 2 km: tiles of 256 texels, the square depth 0, the finest tiles of
 * 1 m texels (a tile of 256 squares at depth 0). */
export function worldOf(size, groundStep = 0, mostPxPerSquare = 80 * 2000 * 2, room = { slots: Infinity, w: 780, h: 1688 }) {
  const whole = Math.floor(Math.log2(256 / size)), meta = { size: 256, gutter: 1, depths: [whole, 11] };
  const map = { w: size, h: size, cell_m: 2000, square_depth: 0 };
  return P.gridOf(meta, map, mostPxPerSquare, groundStep, room);
}
/** A screen of a camera that shows the squares from (`x`, `y`) at `s` css px a square. */
export const screenOf = (x, y, s, w = 390, h = 844, dpr = 2) => ({ cam: { s, ox: -x * s, oy: -y * s }, then: { s, ox: -x * s, oy: -y * s }, w, h, dpr, copies: [-x * s], wrap: false });
/** The focus field `focus` (a new one: the levels start at the plates') stepped to time `now` ms over the screen `sc`, the plates held being those `slotOf` names. */
export function fieldOf(g, sc, slotOf, focus = new P.Focus(), now = 0) {
  focus.step(g, sc, P.choose(g, sc, slotOf), slotOf, now);
  return focus.field;
}

/** The plates held when the screen `sc` holds, at depth `depth`, only its cells and all the plates above them: the way down from the first depth is whole (`sourceOf`), `slot` names each plate's layer. */
export function pathsOf(g, sc, depth, slot = p => P.keyOf(p.depth, p.x, p.y) + 1) {
  const keys = new Set();
  for (const c of P.cellsInView(g, sc, depth)) for (let d = g.meta.depths[0]; d <= depth; d++) keys.add(P.keyOf(d, c.x >> (depth - d), c.y >> (depth - d)));
  return p => (keys.has(P.keyOf(p.depth, p.x, p.y)) ? slot(p) : null);
}
