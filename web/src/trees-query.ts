// Which plants of the trees' lattice stand inside a shape on the map, as the map draws them: a question put to the GPU's own decision, not a copy of it.
// The page has no list of the plants' places: each mark is decided on the GPU for the cells in view (lib/mark.wgsl `decide`, vegetation.ts). A tool that takes
// trees up (Flick, blow.ts) asks here at the moment it acts: the marks of the trees' lattice are decided for the rectangle about the shape by the cover's own
// pass (`GpuLayer.decide`, into textures of the query's own, as a plate does for its rectangle), and a pass of `trees_query.wgsl` writes, for each cell, the plants
// its mark draws (the sprite, the foot, the height, the crown, the leaves' colour: the numbers `cover.wgsl` draws it from); they are read back at once (the page
// waits for the card: one question a flick) and those whose foot lies in the shape are kept. Where the cover or its programs are not ready, there are none.
import { Uniforms, notMade } from './gpu';
import { detailReady } from './detail';
import { levelsAt, groundTiles, type Squares } from './plate-grid';
import { momentOf } from './map-version';
import { type CoverView } from './vegetation';
import { MARKS_REACH_M, MarkSet } from './textures';
import { BIND, CLUMP_MOST, STANDS, TREE_WORDS } from './layout';
import type { MapState } from './map-state';
import type { Shape } from './walk/walk-reach';
import { inShape } from './walk/walk-reach';
import type { TreeStand } from './blow-types';

/** The query's pixel is a metre of the map (the marks are decided for a rectangle of that many pixels), seen as the finest view of the page does: a plant shows as a mark from
 * the width that many metres of the screen's pixel make a crown (lib/draw.wgsl `CROWN_PX`), so a tree is found however far the map is zoomed out. */
const QUERY_M_PX = 1, QUERY_SEEN_M_PX = 0.02;

/** The marks the query decides, in textures of its own (a plate's are its own; none is taken from a plate being drawn). */
const queryMarks = new MarkSet();

/** The rectangle of the map the shape lies in, m: its west, north, east and south. */
function shapeBox(shape: Shape): [number, number, number, number] {
  const c = Math.cos(shape.turn), s = Math.sin(shape.turn), half = Math.max(shape.lengthM - shape.widthM, 0) / 2, r = shape.widthM / 2;
  const hx = Math.abs(c) * half + r, hy = Math.abs(s) * half + r;
  return [shape.x - hx, shape.y - hy, shape.x + hx, shape.y + hy];
}

/** A draw of the plant at (`x`, `y`) m, 32 bits (the bodies it makes are each their own). */
const treeDraw = (x: number, y: number): number => (Math.imul(Math.round(x * 100), 73856093) ^ Math.imul(Math.round(y * 100), 19349663)) >>> 0;

/** The plants of the trees' lattice whose foot lies in `shape` (m from the map's corner) on the map the page shows, as the map draws them; none where the map, its cover or the
 * program is not ready (the program is asked for, so the next question finds it). */
export function treesIn(st: MapState, shape: Shape): TreeStand[] {
  const gpu = st.gpu, grid = st.grid, layer = st.layer, version = st.versions.shown, land = st.land;
  if (!gpu || !grid || !layer || !version || !land || !detailReady() || notMade(gpu, ['trees_query']).length) return [];
  const [west, north, east, south] = shapeBox(shape), cellM = st.cellM;
  const rect: Squares = [(west - MARKS_REACH_M) / cellM, (north - MARKS_REACH_M) / cellM, (east + MARKS_REACH_M) / cellM, (south + MARKS_REACH_M) / cellM];
  const tiles = groundTiles(grid, levelsAt(grid, st.cam.s * st.drawnDpr()).fine, rect, 0);
  if (!tiles.length || !tiles.every(t => land.tiles.has(t))) return [];
  const s = cellM / QUERY_M_PX, record = layer.record(version.cover, s, QUERY_M_PX / QUERY_SEEN_M_PX);
  if (!record) return [];
  const view: CoverView = {
    ox: -west / QUERY_M_PX, oy: -north / QUERY_M_PX, s, d: 1, seen: QUERY_M_PX / QUERY_SEEN_M_PX, W: Math.ceil((east - west) / QUERY_M_PX), H: Math.ceil((south - north) / QUERY_M_PX),
    page: land.tiles.pageFor(tiles[0].depth, rect), into: queryMarks, moment: momentOf(version), cover: { gen: record.gen, shown: record.shown.map((_, l) => (l === STANDS ? 1 : 0)) }, land: version.land,
  };
  const waiting: string[] = [];
  const decision = layer.decide(gpu, view, waiting);
  const cells = queryMarks.cells[STANDS];
  if (!decision || waiting.length || !cells || cells.cols * cells.rows === 0) return [];
  // The query is asked once, at the moment a tool acts: its marks are decided whole before they are read (no budget: a tool's act waits for nothing).
  layer.decideSome(gpu, decision, Infinity);
  // One row of the target for each cell, its places across.
  const target = gpu.texture('trees', TREE_WORDS * CLUMP_MOST, cells.cols * cells.rows, 'rgba8unorm', 1, 1, true);
  const pass = gpu.pass(target);
  pass.draw('trees_query', { rect: [0, 0, target.w, target.h], binds: { ...decision.binds, [BIND.treeCells]: new Uniforms(1).ivec4(cells.cols).buffer } }, false);
  pass.end();
  const bytes = gpu.readNow(target);
  gpu.drop(target);
  const words = new DataView(bytes.buffer), word = (x: number, y: number) => 4 * (y * target.w + x);
  const out: TreeStand[] = [];
  for (let y = 0; y < target.h; y++) {
    for (let slot = 0; slot < CLUMP_MOST; slot++) {
      const at = (w: number) => word(slot * TREE_WORDS + w, y), sprite = words.getUint32(at(0), true);
      if (sprite === 0) continue;
      const f = (w: number) => words.getFloat32(at(w), true), x = decision.marks.at[0] + f(1), yM = decision.marks.at[1] + f(2);
      if (inShape(shape, x, yM)) out.push({ x, y: yM, heightM: f(3), crownM: f(4), sprite: sprite - 1, leaf: [f(5), f(6), f(7)], seed: treeDraw(x, yM) });
    }
  }
  return out;
}
