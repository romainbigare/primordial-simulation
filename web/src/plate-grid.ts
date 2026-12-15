// The plates' grid: the world-space quadtree of the slow layer's pictures. A plate `(depth, x, y)` covers the squares of
// the ground tile with the same key, so one addressing serves both. Pure: no GPU, no DOM.
import { type MapOf, type PlateAt, type Squares, type TileMeta, across, squaresOf } from './ground-types';

export type { PlateAt, Squares };
import { PLATE_CHAIN, PLATE_GUTTER, PLATE_PX } from './layout';

// (`PLATE_PX`, the texels a side of a plate's content, and `PLATE_GUTTER`, those of the world drawn round it, are shared
// with the compose's shader: layout.ts.)
/** Texels a side of a plate as stored. */
export const PLATE_SIDE = PLATE_PX + 2 * PLATE_GUTTER;
/** The most a plate is stretched on screen, drawn pixels a texel: past it the next finer depth is shown. Shrunk, a plate
 * shows at no less than half of it (the finer depth shows from there). */
export const PLATE_SOFTEST_PX = 1.25;
/** Octaves of zoom, from a switch of depth, over which the zoom's level rises from the parent's depth to the finer depth (a mip level
 * by the scale alone, so a crown comes in as the fingers move and stops when they stop). */
export const ZOOM_BAND = 0.3;
/** The coarsest depths, counted from the first, that stay resident for ever (one plate holds the map at the first). */
export const BASE_DEPTHS = 3;

/** How many depths coarser than a plate the ground it reads is, where a touch screen's one worker makes the ground's tiles: a
 * tile serves 16 plates (a ground texel of four plate texels) so that a zoom asks for a few tiles a level. One to one elsewhere
 * (`GROUND_STEP`, map-state.ts). */
export const TOUCH_GROUND_STEP = 2;

/** What the device gives the plates: the slots of its arrays and the size of its screen in drawn pixels. `levelsAt` keeps the field to the depth at which a version
 * shown and a version pending, side by side, fit the slots. */
export interface Room { slots: number; w: number; h: number }

/** The plates' grid: the ground's tiles, the map, the finest depth of a plate, how many depths coarser than a plate
 * the ground it reads is (0, or 1 where a ground texel is two plate texels), and the room the device gives the plates. */
export interface Grid { meta: TileMeta; map: MapOf; top: number; groundStep: number; room: Room }

/** The grid of a map whose plates reach the depth at which a texel is no larger than a drawn pixel at `mostPxPerSquare`
 * drawn pixels a square. */
export function gridOf(meta: TileMeta, map: MapOf, mostPxPerSquare: number, groundStep: number, room: Room): Grid {
  const finer = Math.ceil(Math.log2(Math.max(mostPxPerSquare * (meta.size / PLATE_PX), 1)));
  return { meta, map, top: Math.max(map.square_depth + finer, meta.depths[0]), groundStep, room };
}

/** The squares a plate covers (the map's edge may cut it). */
export function squaresOfPlate(g: Grid, p: PlateAt): Squares {
  const side = squaresOf(g.meta, g.map, p.depth);
  return [p.x * side, p.y * side, (p.x + 1) * side, (p.y + 1) * side];
}

/** Metres a texel of a plate of `depth` spans. */
export function texelM(g: Grid, depth: number): number { return (squaresOf(g.meta, g.map, depth) * g.map.cell_m) / PLATE_PX; }

/** The plate one depth coarser that holds `p`. */
export function parentOf(p: PlateAt): PlateAt { return { depth: p.depth - 1, x: p.x >> 1, y: p.y >> 1 }; }

/** The plate of `depth` (not finer than `p`) that holds `p`. */
export function ancestorAt(p: PlateAt, depth: number): PlateAt { const up = p.depth - depth; return { depth, x: p.x >> up, y: p.y >> up }; }

/** Whether `p` is of the depths that are never dropped. */
export function isBase(g: Grid, p: PlateAt): boolean { return p.depth < g.meta.depths[0] + BASE_DEPTHS; }

/** The ground tiles a plate reads: those at its ground depth under its squares grown by `reachM` (the farthest a mark or a
 * shadow reaches), inside the map, row by row. The ground depth is the plate's less `groundStep`, kept within the ground's. */
export function groundUnder(g: Grid, p: PlateAt, reachM: number): PlateAt[] { return groundTiles(g, p.depth, squaresOfPlate(g, p), reachM); }

/** The depth of the ground tiles a draw of depth `depth` (a plate's) reads: its own less `groundStep`, kept within the ground's. */
export function groundDepth(g: Grid, depth: number): number {
  const [d0, d1] = g.meta.depths;
  return Math.min(Math.max(depth - g.groundStep, d0), d1);
}

/** The ground tiles a draw of depth `depth` (a plate's) reads under the squares `under` grown by `reachM`: those at its ground depth (`groundDepth`), inside the map, row by row. */
export function groundTiles(g: Grid, depth: number, under: Squares, reachM: number): PlateAt[] {
  const own = groundDepth(g, depth);
  const side = squaresOf(g.meta, g.map, own), [nx, ny] = across(g.meta, g.map, own), grow = reachM / g.map.cell_m;
  const [x0, y0, x1, y1] = under;
  const lo = (from: number, n: number) => Math.min(Math.max(Math.floor((from - grow) / side), 0), n - 1);
  const hi = (to: number, n: number) => Math.min(Math.max(Math.ceil((to + grow) / side) - 1, 0), n - 1);
  const tiles: PlateAt[] = [];
  for (let y = lo(y0, ny); y <= hi(y1, ny); y++) for (let x = lo(x0, nx); x <= hi(x1, nx); x++) tiles.push({ depth: own, x, y });
  return tiles;
}

/** The most plates the mirror of a screen holds (map-season.ts `mirrorOf`) when the cells are the plates at `depth` and a plate is `pxPerSquare` drawn pixels a square: the cells
 * the room's screen can touch, at the worst place of the camera, and for each of the `PLATE_CHAIN` depths above them the parents of those (a run of `c` places has at most
 * `c / 2` + 1 parents), and the roots where the chain does not reach them (a window below the chain's first plate adds to the parents only where a cell's level lies below its source). */
export function mirrorMost(g: Grid, depth: number, pxPerSquare: number): number {
  const side = squaresOf(g.meta, g.map, depth) * pxPerSquare, d0 = g.meta.depths[0], levels = Math.min(PLATE_CHAIN, depth - d0 + 1);
  let cols = Math.ceil(g.room.w / side) + 1, rows = Math.ceil(g.room.h / side) + 1, total = 0;
  for (let i = 0; i < levels; i++) {
    const [nx, ny] = across(g.meta, g.map, depth - i);
    cols = Math.min(cols, nx); rows = Math.min(rows, ny);
    total += cols * rows;
    cols = (cols >> 1) + 1; rows = (rows >> 1) + 1;
  }
  const [rx, ry] = across(g.meta, g.map, d0);
  return depth - d0 + 1 > PLATE_CHAIN ? total + rx * ry : total;
}

/** The plates of the base: the first `BASE_DEPTHS` depths, which stay. */
export function baseCount(g: Grid): number {
  let n = 0;
  for (let depth = g.meta.depths[0]; depth < g.meta.depths[0] + BASE_DEPTHS; depth++) { const [nx, ny] = across(g.meta, g.map, depth); n += nx * ny; }
  return n;
}

/** The depth shown at `pxPerSquare` drawn pixels a square, `fine`, whose texel takes in (`PLATE_SOFTEST_PX` / 2, `PLATE_SOFTEST_PX`] drawn
 * pixels, and the level the scale asks of a pixel, `zoom`, a real number in (`fine` - 1, `fine`]: `fine` - 1 where `fine` takes over, rising
 * linearly to `fine` over `ZOOM_BAND` octaves, and `fine` from there to the next switch. Where the grid ends, `zoom` is `fine`.
 * `fine` is never deeper than the slots hold: the deepest depth at which the mirror of the version shown and that of a version pending, and the base, fit the room's slots
 * (twice `mirrorMost`, and `baseCount`); then `zoom` is `fine`, and `cut` is how many depths that took off. So a version pending always lands, and the screen is the
 * same before and after a season begins. */
export function levelsAt(g: Grid, pxPerSquare: number): { fine: number; zoom: number; cut: number } {
  const [d0] = g.meta.depths, sq = g.map.square_depth;
  const octaves = Math.log2(Math.max(pxPerSquare, 1e-9) * (g.meta.size / PLATE_PX) / PLATE_SOFTEST_PX);
  const raw = sq + Math.ceil(octaves), asked = Math.min(Math.max(raw, d0), g.top), base = baseCount(g);
  let fine = asked;
  while (fine > d0 && 2 * mirrorMost(g, fine, pxPerSquare) + base > g.room.slots) fine--;
  if (fine !== raw || fine === d0) return { fine, zoom: fine, cut: asked - fine };
  const since = octaves - Math.ceil(octaves) + 1;
  return { fine, zoom: fine - 1 + Math.min(since / ZOOM_BAND, 1), cut: 0 };
}

/** The smallest box that holds the boxes `a` and `b` (null: none). */
export function joinSquares(a: Squares | null, b: Squares | null): Squares | null {
  return a && b ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : a ?? b;
}

/** Whether the boxes of squares `a` and `b` overlap. */
export function overlaps(a: Squares, b: Squares): boolean { return a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]; }
