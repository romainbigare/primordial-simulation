// The plates' grid: the world-space quadtree of the slow layer's pictures. A plate `(depth, x, y)` covers the squares of
// the ground tile with the same key, so one addressing serves both. Pure: no GPU, no DOM.
import { type MapOf, type PlateAt, type Squares, type TileMeta, across, squaresOf } from './ground-types';

export type { PlateAt, Squares };
import { PLATE_GUTTER, PLATE_PX } from './layout';

// (`PLATE_PX`, the texels a side of a plate's content, and `PLATE_GUTTER`, those of the world drawn round it, are shared
// with the compose's shader: layout.ts.)
/** Texels a side of a plate as stored. */
export const PLATE_SIDE = PLATE_PX + 2 * PLATE_GUTTER;
/** The normal stretch limit in drawn pixels per texel. Past it the next finer depth is shown. Shrunk, a plate
 * shows at half its parent's limit or more. */
export const PLATE_SOFTEST_PX = 1.25;
/** The last level has no finer successor. Start its blend while the parent
 * still has almost one texel per pixel, so thin leaves resolve before zoom stops.
 * The room bound in switchScale applies equally to this transition. */
export const FINAL_TEXEL_PX = 1.04;
function limitAt(g: Grid, depth: number): number {
  return depth === g.top ? FINAL_TEXEL_PX : PLATE_SOFTEST_PX;
}
/** Octaves of zoom, from a switch of depth, over which the zoom's level rises from the parent's depth to the finer depth (a mip level
 * by the scale alone, so a crown comes in as the fingers move and stops when they stop). */
export const ZOOM_BAND = 0.3;
/** The coarsest depths, counted from the first, that stay resident for ever (one plate holds the map at the first). */
export const BASE_DEPTHS = 3;

/** What the device gives the plates: the slots of its arrays and the size of its screen in drawn pixels. `levelsAt` keeps the field to the depth at which a version
 * shown and a version pending, side by side, fit the slots. */
export interface Room { slots: number; w: number; h: number; oblique?: { height: number; threshold: number } }

/** Reserve tilt margins per level at the widest view that can display it.
 * A wheel crossing the overhead point never resizes the grid or invalidates focus. */
function roomHeight(g: Grid, depth: number): number {
  const { h, oblique } = g.room;
  return oblique && 2 * texelM(g, depth) / limitAt(g, depth) > oblique.threshold ? oblique.height : h;
}

/** The plates' grid: the ground's tiles, the map, the finest depth of a plate, how many depths coarser than a plate
 * the ground it reads is (a ground texel spans 2^groundStep plate texels), and the room the device gives the plates. */
export interface Grid { meta: TileMeta; map: MapOf; top: number; groundStep: number; room: Room }

/** The grid of a map whose plates reach the depth at which a texel is no larger than a drawn pixel at `mostPxPerSquare`
 * drawn pixels a square. */
export function gridOf(meta: TileMeta, map: MapOf, mostPxPerSquare: number, groundStep: number, room: Room): Grid {
  const finer = Math.ceil(Math.log2(Math.max(mostPxPerSquare * (meta.size / PLATE_PX), 1)));
  return { meta, map, top: Math.max(map.square_depth + finer, meta.depths[0]), groundStep, room };
}

/** Update the device room and finest depth, keeping the grid for its users. Ignore transient empty screens. */
export function resizeGrid(g: Grid, room: Room, mostPxPerSquare: number): boolean {
  if (room.w <= 0 || room.h <= 0) return false;
  const top = gridOf(g.meta, g.map, mostPxPerSquare, g.groundStep, room).top;
  if (g.room.w === room.w && g.room.h === room.h && g.room.slots === room.slots && g.top === top &&
      g.room.oblique?.height === room.oblique?.height && g.room.oblique?.threshold === room.oblique?.threshold) return false;
  Object.assign(g.room, room);
  g.top = top;
  scalesByGrid.delete(g);
  return true;
}

/** The squares a plate covers (the map's edge may cut it). */
export function squaresOfPlate(g: Grid, p: PlateAt): Squares {
  const side = squaresOf(g.meta, g.map, p.depth);
  return [p.x * side, p.y * side, (p.x + 1) * side, (p.y + 1) * side];
}

/** Metres a texel of a plate of `depth` spans. */
export function texelM(g: Grid, depth: number): number { return (squaresOf(g.meta, g.map, depth) * g.map.cell_m) / PLATE_PX; }

/** Only a cliff fan reads a remote anchor on the ground. A pass uses its own rock sample. */
export const GROUP_GROUND_REACH_M = 42;
/** The largest plate texel that can resolve a group, m (FAN_STONE_M / SPECK_PX.x). */
export const GROUP_GROUND_UNTIL_M = 12;

/** The plate's drawn rectangle, including its gutter. */
export function plateRect(g: Grid, p: PlateAt): Squares {
  const [x0, y0, x1, y1] = squaresOfPlate(g, p), grow = PLATE_GUTTER * texelM(g, p.depth) / g.map.cell_m;
  return [x0 - grow, y0 - grow, x1 + grow, y1 + grow];
}

/** The drawn rectangle and, when groups resolve, the furthest ground their anchors can read. */
export function groundRect(g: Grid, p: PlateAt): Squares {
  const [x0, y0, x1, y1] = plateRect(g, p);
  const grow = (texelM(g, p.depth) < GROUP_GROUND_UNTIL_M ? GROUP_GROUND_REACH_M : 0) / g.map.cell_m;
  return [x0 - grow, y0 - grow, x1 + grow, y1 + grow];
}

/** The plate one depth coarser that holds `p`. */
export function parentOf(p: PlateAt): PlateAt { return { depth: p.depth - 1, x: p.x >> 1, y: p.y >> 1 }; }

/** The plate of `depth` (not finer than `p`) that holds `p`. */
export function ancestorAt(p: PlateAt, depth: number): PlateAt { const up = p.depth - depth; return { depth, x: p.x >> up, y: p.y >> up }; }

/** Whether `p` is of the depths that are never dropped. */
export function isBase(g: Grid, p: PlateAt): boolean { return p.depth < g.meta.depths[0] + BASE_DEPTHS; }

/** The ground tiles a plate reads: those at its ground depth under its squares grown by `reachM` (the farthest a mark or a
 * shadow reaches), inside the map, row by row. The ground depth is the plate's less `groundStep`, kept within the ground's. */
export function groundUnder(g: Grid, p: PlateAt, reachM: number): PlateAt[] { return groundTiles(g, p.depth, squaresOfPlate(g, p), reachM); }

/** The ground tiles a draw of depth `depth` (a plate's) reads under the squares `under` grown by `reachM`: those at its ground depth (less `groundStep`, kept within the ground's), inside the map, row by row. */
export function groundTiles(g: Grid, depth: number, under: Squares, reachM: number): PlateAt[] {
  const [d0, d1] = g.meta.depths, own = Math.min(Math.max(depth - g.groundStep, d0), d1);
  const side = squaresOf(g.meta, g.map, own), [nx, ny] = across(g.meta, g.map, own), grow = reachM / g.map.cell_m;
  const [x0, y0, x1, y1] = under;
  const lo = (from: number, n: number) => Math.min(Math.max(Math.floor((from - grow) / side), 0), n - 1);
  const hi = (to: number, n: number) => Math.min(Math.max(Math.ceil((to + grow) / side) - 1, 0), n - 1);
  const tiles: PlateAt[] = [];
  for (let y = lo(y0, ny); y <= hi(y1, ny); y++) for (let x = lo(x0, nx); x <= hi(x1, nx); x++) tiles.push({ depth: own, x, y });
  return tiles;
}

/** The most plates the mirror of a screen holds (map-season.ts `mirrorOf`) when the cells are the plates at `depth` and a plate is `pxPerSquare` drawn pixels a square. A cell's two windows (the depth it reads, and its source's) lie
 * anywhere from the first depth to `depth`, a cell's level being as low as the 2:1 rule lets it be, so the most is every place above the cells that lies over them: the cells the room's screen can touch, at the worst place of the camera, and
 * at each depth above them the parents of those (a run of `c` places has at most `c / 2` + 1 parents), and the roots. */
export function mirrorMost(g: Grid, depth: number, pxPerSquare: number): number {
  const side = squaresOf(g.meta, g.map, depth) * pxPerSquare, d0 = g.meta.depths[0];
  let cols = Math.ceil(g.room.w / side) + 1, rows = Math.ceil(roomHeight(g, depth) / side) + 1, total = 0;
  for (let d = depth; d > d0; d--) {
    const [nx, ny] = across(g.meta, g.map, d);
    cols = Math.min(cols, nx); rows = Math.min(rows, ny);
    total += cols * rows;
    cols = (cols >> 1) + 1; rows = (rows >> 1) + 1;
  }
  const [rx, ry] = across(g.meta, g.map, d0);
  return total + rx * ry;
}

/** The plates of the base: the first `BASE_DEPTHS` depths, which stay. */
export function baseCount(g: Grid): number {
  let n = 0;
  for (let depth = g.meta.depths[0]; depth < g.meta.depths[0] + BASE_DEPTHS; depth++) { const [nx, ny] = across(g.meta, g.map, depth); n += nx * ny; }
  return n;
}

/** At what scale each finer depth fits both versions and the base. The bound
 * changes only when the screen spans one fewer plate across or down. Compute
 * these thresholds once per grid so the blend into the next depth starts at the
 * actual switch, even when the device cannot hold the requested depth yet. */
const scalesByGrid = new WeakMap<Grid, number[]>();
function switchScale(g: Grid, depth: number): number {
  let scales = scalesByGrid.get(g);
  if (!scales) { scales = []; scalesByGrid.set(g, scales); }
  if (scales[depth] !== undefined) return scales[depth];
  const { w, slots } = g.room, h = roomHeight(g, depth), side = squaresOf(g.meta, g.map, depth), base = baseCount(g);
  let span = PLATE_PX * limitAt(g, depth) / 2;
  while (2 * mirrorMost(g, depth, span / side) + base > slots) {
    const cols = Math.ceil(w / span), rows = Math.ceil(h / span);
    const next = Math.min(cols > 1 ? w / (cols - 1) : Infinity, rows > 1 ? h / (rows - 1) : Infinity);
    if (!Number.isFinite(next)) return scales[depth] = Infinity;
    // A rounded-down quotient must cross the boundary on the next iteration.
    span = Math.max(next, span) * (1 + Number.EPSILON);
  }
  return scales[depth] = span / side;
}

/** Ask for a new depth when the parent reaches its stretch limit. When the device
 * limit defers it, begin its blend at the scale that can actually hold it.
 * The same threshold applies on the way out, independent of the camera path. */
export function levelsAt(g: Grid, pxPerSquare: number): { fine: number; zoom: number; cut: number } {
  const [d0] = g.meta.depths, sq = g.map.square_depth;
  const scale = Math.max(pxPerSquare, 1e-9) * (g.meta.size / PLATE_PX);
  let asked = Math.min(Math.max(sq + Math.ceil(Math.log2(scale / PLATE_SOFTEST_PX)), d0), g.top);
  if (asked === g.top - 1 && scale > FINAL_TEXEL_PX * 2 ** (asked - sq)) asked = g.top;
  let fine = asked;
  while (fine > d0 && pxPerSquare < switchScale(g, fine)) fine--;
  const since = fine === d0 ? ZOOM_BAND : Math.log2(pxPerSquare / switchScale(g, fine));
  return { fine, zoom: fine - 1 + Math.min(since / ZOOM_BAND, 1), cut: asked - fine };
}

/** The smallest box that holds the boxes `a` and `b` (null: none). */
export function joinSquares(a: Squares | null, b: Squares | null): Squares | null {
  return a && b ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : a ?? b;
}

/** The part of the box `a` inside the box `b` (null: none). */
export function cutSquares(a: Squares, b: Squares): Squares | null {
  return overlaps(a, b) ? [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])] : null;
}

/** The squares about a square that a square's numbers are blended into: what changes a square is drawn again that far round it. */
export const BLEND_SQUARES = 1;

/** The box of squares `box` with the squares about it that a square's numbers are blended into, within a map `w` x `h`. */
export function blendedBox(box: Squares, w: number, h: number): Squares {
  return [Math.max(box[0] - BLEND_SQUARES, 0), Math.max(box[1] - BLEND_SQUARES, 0), Math.min(box[2] + BLEND_SQUARES, w), Math.min(box[3] + BLEND_SQUARES, h)];
}

/** The most boxes a list of places holds. */
const BOXES_MOST = 4;
/** Two boxes join where the box that holds both is at most this many times their areas together: two places far apart stay two. */
const JOIN_SLACK = 1.25;
const areaOfBox = (a: Squares): number => (a[2] - a[0]) * (a[3] - a[1]);
/** What joining `a` and `b` adds to the squares drawn again. */
const joinCost = (a: Squares, b: Squares): number => areaOfBox(joinSquares(a, b)!) - areaOfBox(a) - areaOfBox(b);

/** The list `list` of boxes of squares with `box` in it: joined to a box where the joined one is hardly larger than the two, and the two that cost least to join where the list is full. A new list. */
export function addBox(list: readonly Squares[], box: Squares): Squares[] {
  const out = list.slice();
  let next = box;
  for (let i = 0; i < out.length; i++) {
    const joined = joinSquares(out[i], next)!;
    if (areaOfBox(joined) > JOIN_SLACK * (areaOfBox(out[i]) + areaOfBox(next))) continue;
    next = joined;
    out.splice(i, 1);
    i = -1;
  }
  out.push(next);
  while (out.length > BOXES_MOST) {
    let best: [number, number] = [0, 1];
    for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) if (joinCost(out[i], out[j]) < joinCost(out[best[0]], out[best[1]])) best = [i, j];
    const joined = joinSquares(out[best[0]], out[best[1]])!;
    out.splice(best[1], 1);
    out.splice(best[0], 1, joined);
  }
  return out;
}

/** Whether the boxes of squares `a` and `b` overlap. */
export function overlaps(a: Squares, b: Squares): boolean { return a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]; }
