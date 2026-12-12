// Drawing a plate of the slow layer into a layer of the plates' arrays (docs: strategy "2.4 Drawing plates in the background"). A plate's bytes are a pure
// function of its place, the world and the assets: it is drawn at the pixel size of its own texel (`plateCamera`), never at the screen's, with the ground read
// from the page of its own rectangle (never the view's), and its gutter holds the world beyond its edge, so two plates that meet agree on their border.
// A plate is drawn alone to its end, in slices of rows (`drawPlate`): the plant cover's marks are decided once for the plate's rectangle (`PlateDrawing`,
// owned by the plate being drawn) and every slice draws from that decision, so nothing between two slices can take the marks away.
import { HeldGpu, Pass, Target, Texture, notMade } from './gpu';
import type { Camera } from './gesture';
import { openSea } from './field-window';
import { detailSide } from './detail';
import type { CoverDecision, CoverView } from './vegetation';
import type { GpuLayer } from './map-types';
import type { MapState } from './map-state';
import { MARKS_REACH_M } from './textures';
import { PLATE_GUTTER, PLATE_PX } from './layout';
import { type Grid, type PlateAt, type Squares, PLATE_SIDE, groundUnder, squaresOfPlate, texelM } from './plate-grid';
import type { PlateArrays } from './plate-arrays';
import type { PlateStore } from './plate-store';
import { fireTime, drawMap } from './map-drawing';
import { between } from './between';

/** The programs a plate is drawn with besides the plant cover's. */
const GROUND_PROGRAMS = ['backdrop', 'land'];
/** The programs that decide and draw the plant cover's marks. */
const COVER_PROGRAMS = ['marks', 'reach', 'cover'];

/** The plant cover as plates draw it: a layer of the map (`GpuLayer`) that decides its marks for a view and draws them as decided (vegetation.ts). */
export type CoverLayer = GpuLayer & {
  decide(gpu: HeldGpu, v: CoverView, now: number, waiting: string[]): CoverDecision | null;
  drawDecided(p: Pass, d: CoverDecision): void;
};

/** What `drawPlate` reads of the map: the map's state, with the plant cover that decides its marks for a view, the plates' arrays and store and the grid of plates
 * (MapState holds the last three). */
export type PlateState = MapState & { layer: CoverLayer | null; arrays: PlateArrays; store: PlateStore; grid: Grid };

/** The camera that draws plate `p`, and the pixels of the target a css pixel (`k`, the screen's drawn pixels a css pixel `dpr`): the plate's content, `PLATE_PX` texels across,
 * starts `PLATE_GUTTER` texel in from the layer's corner, so each texel is `texelM` m across, and what is sized in css pixels is sized as on the screen. */
export function plateCamera(g: Grid, p: PlateAt, dpr: number): { cam: Camera; k: number } {
  const [x0, , x1] = squaresOfPlate(g, p);
  return { cam: { s: PLATE_PX / ((x1 - x0) * dpr), ox: (PLATE_GUTTER - p.x * PLATE_PX) / dpr, oy: (PLATE_GUTTER - p.y * PLATE_PX) / dpr }, k: dpr };
}

/** The squares whose ground a plate's marks read: its own grown by `MARKS_REACH_M` (and by the gutter). */
export function groundRect(g: Grid, p: PlateAt): Squares {
  const [x0, y0, x1, y1] = squaresOfPlate(g, p), grow = MARKS_REACH_M / g.map.cell_m + (PLATE_GUTTER * (x1 - x0)) / PLATE_PX;
  return [x0 - grow, y0 - grow, x1 + grow, y1 + grow];
}

/** The places (css px, the first copy's corner) of the copies of the map that lie in the plate's layer: one on an island, and on a globe, which repeats east and west, those whose
 * columns reach the layer (so the gutter holds the neighbour copy's edge, and past the map's edge the map repeats as the screen shows it). */
export function copiesAt(st: Pick<MapState, 'w' | 'globe'>, cam: Camera, k: number): number[] {
  const across = st.w * cam.s * k;
  if (!st.globe) return [cam.ox];
  const first = Math.floor(-cam.ox * k / across), last = Math.ceil((PLATE_SIDE - cam.ox * k) / across) - 1;
  return Array.from({ length: last - first + 1 }, (_, c) => cam.ox + (first + c) * st.w * cam.s);
}

/** The plate being drawn: where, from which of the world's moments, and the plant cover's marks decided for it. */
export class PlateDrawing {
  /** The marks decided for each copy of the map in the plate (null: none shows there). With several copies the marks are decided again before each draw (the textures they are
   * in are one set), still for the same view. */
  readonly decisions: (CoverDecision | null)[] = [];
  readonly copies: { rect: number[]; frame: number[] }[] = [];
  trees: number | null = null;
  water: number | null = null;
  constructor(readonly slot: number, readonly at: PlateAt, readonly xs: number[], readonly cam: Camera, readonly k: number, readonly now: number) {}
}

/** Whether plate `p`'s ground and the models its cover is drawn from are loaded. */
function dataReady(st: PlateState, p: PlateAt): boolean {
  if (st.land && (detailSide() === 0 || !groundUnder(st.grid, p, MARKS_REACH_M).every(t => st.land!.tiles.has(t)))) return false;
  return st.land !== null || st.mapOf !== null;
}

/** The page of the ground tiles plate `p` is drawn from: the tiles at its ground depth under its rectangle grown by the marks' reach. */
function pageOf(st: PlateState, p: PlateAt) {
  return st.land!.tiles.pageFor(groundUnder(st.grid, p, MARKS_REACH_M)[0].depth, groundRect(st.grid, p));
}

/** The view of the cover's marks for copy `c` of the plate being drawn. */
function coverView(st: PlateState, d: PlateDrawing, c: number): CoverView {
  return { ox: d.xs[c], oy: d.cam.oy, s: d.cam.s, d: d.k, seen: d.k, W: PLATE_SIDE / d.k, H: PLATE_SIDE / d.k, clip: [0, 0, PLATE_SIDE, PLATE_SIDE], page: pageOf(st, d.at) };
}

/** Decide the marks of the plate in the first slice, and take its layers of the trees' and the water's arrays. */
function begin(st: PlateState, gpu: HeldGpu, slot: number, p: PlateAt): PlateDrawing | null {
  const { arrays, grid: g } = st, { cam, k } = plateCamera(g, p, st.drawnDpr()), xs = copiesAt(st, cam, k);
  const d = new PlateDrawing(slot, p, xs, cam, k, fireTime());
  const stamp = st.store.slot(slot)?.used ?? 0, [x0, y0, x1, y1] = squaresOfPlate(g, p);
  arrays.release(slot);
  st.beat.release(slot);
  gpu.begin();
  const waiting: string[] = [];
  if (st.land && st.layer) xs.forEach((_, c) => d.decisions.push(st.layer!.decide(gpu, coverView(st, d, c), d.now, waiting)));
  if (waiting.length) return null;
  if (d.decisions.some(m => m)) d.trees = arrays.takeTrees(slot, stamp);
  if (st.land?.watered(x0, y0, x1 - x0, y1 - y0, texelM(g, p.depth))) d.water = arrays.takeWater(slot, stamp);
  return d;
}

/** The targets the plate's ground is drawn into: its colour layer, and the water's numbers beside it where it has moving water. */
function mapTarget(st: PlateState, d: PlateDrawing, clip: number[]) {
  const { arrays } = st, layer = (t: typeof arrays.colour, at: number): Target => ({ of: t, layer: at });
  return { into: layer(arrays.colour, d.slot), clear: [...openSea(), 1], clip, data: d.water === null ? undefined : [layer(arrays.motionA, d.water), layer(arrays.motionB, d.water)], copies: d.copies };
}

/** Draw the plant cover over the ground of the rows `clip` of the plate: the marks decided at its first slice, copy by copy. */
function drawCover(st: PlateState, gpu: HeldGpu, d: PlateDrawing, clip: number[]): void {
  const { arrays, layer } = st;
  if (!layer || !d.decisions.some(m => m)) return;
  const at = (t: Texture, n: number | null): Target | null => (n === null ? null : { of: t, layer: n });
  const to = { picture: at(arrays.colour, d.slot)!, trees: at(arrays.trees, d.trees), motion: at(arrays.motionA, d.water) };
  const waiting: string[] = [];
  d.xs.forEach((_, c) => {
    const decision = d.xs.length === 1 ? d.decisions[c] : layer.decide(gpu, coverView(st, d, c), d.now, waiting);
    if (decision) st.live.coverInto(gpu, to, p => layer.drawDecided(p, decision), clip);
  });
}

/** Draw rows `rows` (first, end: of the plate's `PLATE_SIDE`, gutter included) of plate `p` into layer `slot` of the plates' colour array and, in the same passes, its trees' depth and its
 * moving water into their layers. The first slice (`first`) decides the plate's marks, takes its side layers and notes the plate's moving water for the beat (beat.ts); the rest
 * draw from that. False where a program or data the plate needs is not ready, or the slice is not of the plate being drawn: it is not whole then. A plate whose last row is drawn is whole. */
export function drawPlate(st: PlateState, gpu: HeldGpu, slot: number, p: PlateAt, rows: [number, number], first: boolean): boolean {
  const { arrays } = st;
  if (notMade(gpu, st.land ? [...GROUND_PROGRAMS, ...COVER_PROGRAMS] : GROUND_PROGRAMS).length || !dataReady(st, p)) return false;
  if (first) arrays.drawing = begin(st, gpu, slot, p);
  const d = arrays.drawing;
  if (!d || d.slot !== slot || d.at.depth !== p.depth || d.at.x !== p.x || d.at.y !== p.y) return false;
  const clip = [0, rows[0], PLATE_SIDE, rows[1] - rows[0]], page = st.land ? pageOf(st, p) : undefined;
  const moment = between.now();
  const out = drawMap(st, gpu, mapTarget(st, d, clip), d.xs, d.k, d.k, [PLATE_SIDE, PLATE_SIDE], [], { cam: { ...d.cam, ox: d.xs[0] }, page, now: d.now });
  out.end();
  drawCover(st, gpu, d, clip);
  if (first && d.water !== null) st.beat.drawn(slot, { copies: d.copies, at: moment.realS, share: moment.share, wind: st.land?.windNow() ?? null });
  if (rows[1] >= PLATE_SIDE) arrays.drawing = null;
  return true;
}
