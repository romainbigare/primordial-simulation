// Which plants of the trees' lattice stand inside a shape on the map, as the map draws them: a question put to the GPU's own decision, not a copy of it.
// The page has no list of the plants' places: each mark is decided on the GPU for the cells of the trees' tiles (lib/mark.wgsl `decide`, tree-tiles.ts). A tool that takes
// trees up (Flick, blow.ts) asks here before it acts: the blocks of the trees' tiles about the shape are decided at once by the cover's own
// pass (`GpuLayer.prepare`, as a plate does for its rectangle), and a pass of `trees_query.wgsl` writes, for each cell, the plants
// its mark draws (the sprite, the foot, the height, the crown, the leaves' colour: the numbers `cover.wgsl` draws it from); they are read back once the card has drawn them
// (the page does not wait: one question a flick, asked when the hand lets go) and those whose foot lies in the shape are kept. Where the cover or its programs are not ready, there are none.
import { Uniforms, notMade } from './gpu';
import { detailReady } from './detail';
import { spend } from './cost';
import { TOOL_QUESTIONS } from './batch-log';
import { groundTiles, levelsAt, type Squares } from './plate-grid';
import { behindSquares, momentOf } from './map-version';
import { screenOf } from './map-plan';
import { squaresRank } from './plate-rank';
import { cellsOver, tileSquares } from './tree-tiles';
import { type CoverView } from './vegetation';
import { BIND, CLUMP_MOST, STANDS, TREE_WORDS } from './layout';
import type { MapState } from './map-state';
import type { Shape } from './walk/walk-reach';
import { inShape } from './walk/walk-reach';
import type { TreeStand } from './blow-types';

/** The query's pixel is a metre of the map (the marks are decided for a rectangle of that many pixels), seen as the finest view of the page does: a plant shows as a mark from
 * the width that many metres of the screen's pixel make a crown (lib/draw.wgsl `CROWN_PX`), so a tree is found however far the map is zoomed out. */
const QUERY_M_PX = 1, QUERY_SEEN_M_PX = 0.02;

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
export async function treesIn(st: MapState, shape: Shape): Promise<TreeStand[]> {
  const gpu = st.gpu, grid = st.grid, layer = st.layer, version = st.versions.shown, land = st.land;
  if (!gpu || !grid || !layer || !version || !land || !detailReady() || notMade(gpu, ['trees_query']).length) return [];
  const [west, north, east, south] = shapeBox(shape), cellM = st.cellM;
  const s = cellM / QUERY_M_PX, record = layer.record(version.cover, s, QUERY_M_PX / QUERY_SEEN_M_PX);
  if (!record) return [];
  const rect: Squares = [west / cellM, north / cellM, east / cellM, south / cellM], cover = { gen: record.gen, shown: record.shown.map((_, l) => (l === STANDS ? 1 : 0)) };
  const under = groundTiles(grid, levelsAt(grid, st.cam.s * st.drawnDpr()).fine, rect, 0);
  if (!under.length || !under.every(t => land.tiles.has(t))) return [];
  const sc = screenOf(st, grid), view: CoverView = {
    ground: t => land.tiles.has(t),
    ox: -west / QUERY_M_PX, oy: -north / QUERY_M_PX, s, d: 1, seen: QUERY_M_PX / QUERY_SEEN_M_PX, W: Math.ceil((east - west) / QUERY_M_PX), H: Math.ceil((south - north) / QUERY_M_PX),
    page: land.tiles.pageFor(under[0].depth, rect), moment: momentOf(version), cover, land: version.land, blows: version.marks,
    trees: { grid, version: version.id, aside: false, behind: (squares, madeFor) => behindSquares(squares, madeFor, version), rankOf: t => squaresRank(grid, sc, tileSquares(grid, t)) },
  };
  const waiting: string[] = [];
  const decision = layer.prepare(gpu, view, waiting);
  if (!decision || waiting.length) return [];
  if (decision.todo.length) {
    const deciding = layer.decidingOf(gpu, decision.todo);
    while (deciding.todo.length) layer.decideSome(gpu, deciding, Infinity);
  }
  const [cx, cy] = [cellsOver(STANDS, decision.marks.at[0], decision.marks.at[0] + (east - west), 0), cellsOver(STANDS, decision.marks.at[1], decision.marks.at[1] + (south - north), 0)], cells = { cols: cx[1] - cx[0] + 1, rows: cy[1] - cy[0] + 1 };
  if (cells.cols * cells.rows === 0) return [];
  // One row of the target for each cell, its places across.
  spend(TOOL_QUESTIONS, 1);
  const target = gpu.texture('trees', TREE_WORDS * CLUMP_MOST, cells.cols * cells.rows, 'rgba8unorm', 1, 1, true);
  const pass = gpu.pass(target);
  pass.draw('trees_query', { rect: [0, 0, target.w, target.h], binds: { ...decision.binds, [BIND.treeCells]: new Uniforms(1).ivec4(cells.cols).buffer } }, false);
  pass.end();
  const corner = decision.marks.at, bytes = await gpu.read(target);
  gpu.drop(target);
  if (gpu.lost()) return [];
  const words = new DataView(bytes.buffer), word = (x: number, y: number) => 4 * (y * target.w + x);
  const out: TreeStand[] = [];
  for (let y = 0; y < target.h; y++) {
    for (let slot = 0; slot < CLUMP_MOST; slot++) {
      const at = (w: number) => word(slot * TREE_WORDS + w, y), sprite = words.getUint32(at(0), true);
      if (sprite === 0) continue;
      const f = (w: number) => words.getFloat32(at(w), true), x = corner[0] + f(1), yM = corner[1] + f(2);
      if (inShape(shape, x, yM)) out.push({ x, y: yM, heightM: f(3), crownM: f(4), sprite: sprite - 1, leaf: [f(5), f(6), f(7)], lean: [f(8), f(9)], design: f(10), wood: f(11), seed: treeDraw(x, yM) });
    }
  }
  return out;
}
