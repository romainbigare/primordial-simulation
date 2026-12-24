// Drawing a plate of the slow layer into a layer of the plates' arrays (docs: strategy "2.4 Drawing plates in the background"). A plate's bytes are a pure
// function of its place, the world and the assets: it is drawn at the pixel size of its own texel (`plateCamera`), never at the screen's, with the ground read
// from the page of its own rectangle (never the view's), and its gutter holds the world beyond its edge, so two plates that meet agree on their border.
// A plate is begun (`startPlate`): where the plate it takes the place of serves, that one is copied into it and only the part that changed is drawn (plate-part.ts). The plant cover's marks of the part are
// decided once (`decidePlate`: a few cells at a time) and it is drawn alone to its end, in slices of the part's rows (`drawPlate`). The decision is owned by the plate being drawn (`PlateDrawing`) and every slice draws from it, so nothing between two
// slices can take the marks away.
import { type Box, HeldGpu, Target, Texture, notMade } from './gpu';
import type { Camera } from './gesture';
import { openSea } from './field-window';
import { detailReady } from './detail';
import type { CoverDraw, CoverView } from './vegetation';
import type { Deciding } from './deciding';
import { type TileAt, tileGround } from './tree-tiles';
import type { MapState } from './map-state';
import type { CoverRecord } from './textures';
import type { Blow } from './blow-book';
import type { Reads } from './ground-types';
import { PLATE_GUTTER, PLATE_PX } from './layout';
import { type Grid, type PlateAt, PLATE_SIDE, groundRect, groundTiles, plateRect, squaresOfPlate, texelM } from './plate-grid';
import { NO_TREES, type PlateArrays, type Layers } from './plate-arrays';
import { platePart } from './plate-part';
import type { PlateStore } from './plate-store';
import { drawMap } from './map-drawing';
import { BOOK, spend, timed } from './cost';
import type { Moment } from './between';
import { type FieldsOf, type Version, behindSquares } from './map-version';

/** The programs a plate is drawn with besides the plant cover's. */
const GROUND_PROGRAMS = ['backdrop', 'land'];
/** The programs that decide and draw the plant cover's marks. */
const COVER_PROGRAMS = ['marks', 'reach', 'cover'];

/** What `drawPlate` reads of the map: the map's state, the plates' arrays and store and the grid of plates
 * (MapState holds the last three). */
export type PlateState = MapState & { arrays: PlateArrays; store: PlateStore; grid: Grid };

/** The map's state as `drawPlate` reads it, where its arrays and its grid are made (null: not yet). */
export function plateState(st: MapState): PlateState | null { return st.arrays && st.grid ? (st as PlateState) : null; }

/** The camera that draws plate `p`, and the pixels of the target a css pixel (`k`, the screen's drawn pixels a css pixel `dpr`): the plate's content, `PLATE_PX` texels across,
 * starts `PLATE_GUTTER` texel in from the layer's corner, so each texel is `texelM` m across, and what is sized in css pixels is sized as on the screen. */
export function plateCamera(g: Grid, p: PlateAt, dpr: number): { cam: Camera; k: number } {
  const [x0, , x1] = squaresOfPlate(g, p);
  return { cam: { s: PLATE_PX / ((x1 - x0) * dpr), ox: (PLATE_GUTTER - p.x * PLATE_PX) / dpr, oy: (PLATE_GUTTER - p.y * PLATE_PX) / dpr }, k: dpr };
}

/** What plate `p`'s ground draw reads of the ground: its tiles (`plateGround`) and its rectangle (`plateRect`) in m from the map's north-west corner, where `cellM` is a square's side (ground-types.ts `Reads`). */
export function groundReads(g: Grid, p: PlateAt, cellM: number): Reads { return { tiles: plateGround(g, p), window: plateRect(g, p).map(v => v * cellM) }; }

/** The ground tiles plate `p` reads, including its anchored feature probes. */
export function plateGround(g: Grid, p: PlateAt): PlateAt[] { return groundTiles(g, p.depth, groundRect(g, p), 0); }

/** The tiles of the trees plate `p` reads of the cover generation `coverGen` (none where the generation is not alive or no lattice shows at its texel), and the ground tiles those and the plate itself read. */
export function plateReads(st: MapState, g: Grid, p: PlateAt, coverGen: number): { trees: TileAt[]; ground: PlateAt[] } {
  const { cam, k } = plateCamera(g, p, st.drawnDpr()), rec = st.layer?.record(coverGen, cam.s, k);
  const trees = rec ? st.layer!.treesRead(g, plateRect(g, p), texelM(g, p.depth), rec) : [];
  return { trees, ground: [...plateGround(g, p), ...trees.flatMap(t => tileGround(g, t).tiles)] };
}

/** The places (css px, the first copy's corner) of the copies of the map that lie in the plate's layer: one on an island, and on a globe, which repeats east and west, those whose
 * columns reach the layer (so the gutter holds the neighbour copy's edge, and past the map's edge the map repeats as the screen shows it). */
export function copiesAt(st: Pick<MapState, 'w' | 'globe'>, cam: Camera, k: number): number[] {
  const across = st.w * cam.s * k;
  if (!st.globe) return [cam.ox];
  const first = Math.floor(-cam.ox * k / across), last = Math.ceil((PLATE_SIDE - cam.ox * k) / across) - 1;
  return Array.from({ length: last - first + 1 }, (_, c) => cam.ox + (first + c) * st.w * cam.s);
}

/** The plate being drawn: the slot it takes, its place and the version of the world it is of, the rows drawn of its part so far and, once it began
 * (`begun`: then also the part drawn, texels of its layer, and whether the rest was copied), the moment all its slices are drawn at, where the map's copies lie in it and the plant cover's marks prepared for it, `decided` once all their cells are. */
export class PlateDrawing {
  /** The ground draw's footprint stays fixed across slices. Its page can change as tiles move. */
  reads: Reads | null = null;
  rows = 0;
  part: Box = [0, 0, PLATE_SIDE, PLATE_SIDE];
  copied = false;
  begun = false;
  decided = false;
  xs: number[] = [];
  cam: Camera = { s: 1, ox: 0, oy: 0 };
  k = 1;
  moment: Moment | null = null;
  /** What the plate reads of the cover, taken once when it begins (null: none is drawn), and the generation of the live map's month it reads. */
  cover: CoverRecord | null = null;
  land = 0;
  /** What makes the fields of the map's squares it reads, taken from its version when it begins (null: none). */
  fields: FieldsOf | null = null;
  /** The marks of blows it shows, taken from its version when it begins. */
  blows: readonly Blow[] = [];
  /** The marks of each copy of the map in the plate (null: none shows there), and the blocks of the trees' tiles still to decide for all of them (null: all are). */
  readonly covers: (CoverDraw | null)[] = [];
  deciding: Deciding | null = null;
  trees: number | null = null;
  water: number | null = null;
  constructor(readonly slot: number, readonly at: PlateAt, readonly version: number) {}
}

/** Which ground tiles a plate of the version numbered `id` may be drawn from. A version of places drawn aside keeps the world of the version shown, so the
 * tiles the card holds are right for it, made again or not (`GroundTiles.holds`); any other waits for the ground as it is built now. */
export function groundFor(st: Pick<PlateState, 'land' | 'versions'>, id: number): (t: PlateAt) => boolean {
  const tiles = st.land!.tiles, pending = st.versions.pending;
  return pending?.id === id && pending.boxes ? t => tiles.holds(t) : t => tiles.has(t);
}

/** The plan pinned the plate and tree inputs at slot admission. Recheck residency on every
 * slice, even when the plate's footprint has not changed since the last job. */
function dataReady(st: PlateState, d: PlateDrawing, fields: FieldsOf | null): boolean {
  if (!st.land) return fields !== null;
  const slot = st.store.slot(d.slot);
  return !!slot && slot.version === d.version && slot.at === d.at &&
    detailReady() && !!slot.ground?.every(groundFor(st, d.version));
}

/** Read the current page for this plate's ground rectangle. */
function pageOf(st: PlateState, d: PlateDrawing) {
  return st.land!.tiles.pageFor(d.reads!.tiles[0].depth, groundRect(st.grid, d.at));
}

/** The view of the cover's marks for copy `c` of the plate being drawn, of the version `version` of the world (the tiles it reads are of it; `rankOf`: the rank of a tile, for the slots to give up). */
function coverView(st: PlateState, d: PlateDrawing, c: number, version: Version, rankOf: (t: TileAt) => number): CoverView {
  return {
    ox: d.xs[c], oy: d.cam.oy, s: d.cam.s, d: d.k, seen: d.k, W: PLATE_SIDE / d.k, H: PLATE_SIDE / d.k, clip: d.part, page: pageOf(st, d), moment: d.moment!, cover: d.cover!, land: d.land, blows: version.marks, ground: groundFor(st, version.id),
    trees: { grid: st.grid, version: version.id, aside: st.store.slot(d.slot)?.aside ?? false, behind: (squares, madeFor) => behindSquares(squares, madeFor, version), rankOf },
  };
}

/** The layers slot `slot` holds. */
function plateLayers(arrays: PlateArrays, slot: number): Layers { return { slot, trees: arrays.side(slot), water: arrays.water(slot) }; }

/** Begin the plate `d` at `moment` of version `version`: its camera, the part of it to draw, the marks prepared for that part (the blocks of the trees' tiles they read are decided by `decidePlate`), its layers of the trees' and the water's
 * arrays, and the copy of the plate before. False where a program the marks need is not made yet. */
function beginPlate(st: PlateState, gpu: HeldGpu, d: PlateDrawing, moment: Moment, version: Version, rankOf: (t: TileAt) => number): boolean {
  const { arrays, grid: g, store } = st, { cam, k } = plateCamera(g, d.at, st.drawnDpr()), slot = store.slot(d.slot)!;
  const cover = st.land && st.layer ? st.layer.record(version.cover, cam.s, k) : null;
  if (st.land && st.layer && !cover) return false;
  const from = store.before(d.at, slot.aside), before = from === null ? null : plateLayers(arrays, from);
  const sides = { trees: before !== null && before.trees !== NO_TREES, water: before !== null && before.water !== null };
  const { part, copy } = platePart(g, d.at, from === null ? null : store.slot(from), sides, version, k);
  Object.assign(d, { xs: copiesAt(st, cam, k), cam, k, moment, cover, land: version.land, fields: version.fields, blows: version.marks, trees: null, water: null, part, copied: copy });
  if (st.land) d.reads ??= groundReads(g, d.at, st.land.tiles.map.cell_m);
  d.covers.length = 0;
  const stamp = st.frames, [x0, y0, x1, y1] = squaresOfPlate(g, d.at);
  arrays.release(d.slot);
  gpu.begin();
  const waiting: string[] = [];
  if (st.land && st.layer) d.xs.forEach((_, c) => d.covers.push(st.layer!.prepare(gpu, coverView(st, d, c, version, rankOf), waiting)));
  if (waiting.length) return false;
  // (The part may hold no plant where the rest of the plate does: its trees' layer is taken for the copy.)
  if (d.covers.some(m => m) || (copy && sides.trees)) d.trees = arrays.takeTrees(d.slot, stamp);
  if (st.land?.watered(x0, y0, x1 - x0, y1 - y0, texelM(g, d.at.depth), d.reads!.tiles)) d.water = arrays.takeWater(d.slot, stamp);
  if (copy) arrays.copy(gpu, before!, { slot: d.slot, trees: d.trees ?? NO_TREES, water: d.water });
  // All that changed up to here is in the part or in the plate copied.
  slot.due = null;
  slot.marks = version.marks;
  slot.drawn = { dpr: k, trees: d.trees !== null, water: d.water !== null };
  const todo = d.covers.flatMap(c => c?.todo ?? []);
  d.deciding = todo.length ? st.layer!.decidingOf(gpu, todo) : null;
  d.decided = d.deciding === null;
  d.begun = true;
  return true;
}

/** The targets the plate's ground is drawn into: its colour layer (its alpha the far field's crowns' share, lib/season.wgsl: cleared to none), and beside it the water's numbers where it has moving water (discarded where it has none) and its layer of the snow array (cleared to no snow ever). */
function mapTarget(st: PlateState, d: PlateDrawing, clip: number[]) {
  const { arrays } = st, layer = (t: typeof arrays.colour, at: number): Target => ({ of: t, layer: at });
  const water = d.water === null ? [null, null] : [layer(arrays.motionA, d.water), layer(arrays.motionB, d.water)];
  return { into: layer(arrays.colour, d.slot), clear: [...openSea(), 0], clip, data: [...water, layer(arrays.snow, d.slot)] };
}

/** Draw the plant cover of the rows `clip` of the plate into its transparent layer and its trees' depth, both cleared there first: the marks decided before its first slice, copy by copy. */
function drawCover(st: PlateState, gpu: HeldGpu, d: PlateDrawing, clip: number[]): void {
  const { arrays, layer } = st;
  const at = (t: Texture, n: number | null): Target | null => (n === null ? null : { of: t, layer: n });
  const to = { picture: at(arrays.canopy, d.slot)!, trees: at(arrays.trees, d.trees) };
  st.live.coverInto(gpu, to, p => d.covers.forEach(cover => { if (cover) layer!.drawDecided(p, cover); }), clip);
}

/** A plate was not drawn for the reason `why` (`BOOK.refused`): false. */
function refused(why: string): false { spend(why, 1); return false; }

/** Begin the plate `d` at `moment` (the first step a plate has): its camera, its marks prepared and its side layers taken. False where a program or data the plate needs is not ready. */
export function startPlate(st: PlateState, gpu: HeldGpu, d: PlateDrawing, moment: Moment, version: Version, rankOf: (t: TileAt) => number): boolean {
  if (notMade(gpu, st.land ? [...GROUND_PROGRAMS, ...COVER_PROGRAMS] : GROUND_PROGRAMS).length) return refused(BOOK.refused.programs);
  if (!dataReady(st, d, version.fields)) return refused(BOOK.refused.data);
  return timed(BOOK.plateParts.begin, () => beginPlate(st, gpu, d, moment, version, rankOf)) || refused(BOOK.refused.begin);
}

/** Decide up to `limit` cells of the blocks of the trees' tiles the begun plate `d` reads (at least one row of cells): deciding is the card's work of the marks' two passes, sized by the cells they cover. The cells decided;
 * the plate is `decided` once all its blocks are. */
export function decidePlate(st: PlateState, gpu: HeldGpu, d: PlateDrawing, limit: number): number {
  const done = d.deciding && st.layer ? timed(BOOK.plateParts.decide, () => st.layer!.decideSome(gpu, d.deciding!, limit)) : 0;
  d.decided = d.deciding === null || d.deciding.todo.length === 0;
  return done;
}

/** Draw the next `count` rows of the part of the begun and decided plate `d` into layer `d.slot` of the plates' colour array and, in the same passes, its trees' depth and its
 * moving water into their layers, from what `startPlate` and `decidePlate` made, at the moment the plate began. False where a program or
 * data the plate needs is not ready (no row is drawn). A plate whose part's last row is drawn is whole. */
export function drawPlate(st: PlateState, gpu: HeldGpu, d: PlateDrawing, count: number): boolean {
  if (notMade(gpu, st.land ? [...GROUND_PROGRAMS, ...COVER_PROGRAMS] : GROUND_PROGRAMS).length) return refused(BOOK.refused.programs);
  if (!dataReady(st, d, d.fields)) return refused(BOOK.refused.data);
  const at = d.moment!, [x, y, width] = d.part, clip = [x, y + d.rows, width, count], page = st.land ? timed(BOOK.plateParts.page, () => pageOf(st, d)) : null;
  timed(BOOK.plateParts.ground, () => drawMap(st, gpu, mapTarget(st, d, clip), d.xs, d.k, d.k, [PLATE_SIDE, PLATE_SIDE], { cam: { ...d.cam, ox: d.xs[0] }, page, reads: d.reads, moment: at, cover: d.cover, land: d.land, fields: d.fields, marks: d.blows, part: d.part }));
  timed(BOOK.plateParts.cover, () => drawCover(st, gpu, d, clip));
  d.rows += count;
  return true;
}
