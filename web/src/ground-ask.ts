// Which tiles a view asks for: its depth, its tiles there and at the depths about it, in the order they are made in.
import { MOST_DRAWN_PX, type View } from './map';
import { Kept, MOST_TILES, MapOf, TileMeta, across, keyOf, squaresOf } from './ground-types';

/** The view's tiles are asked for this share of its width and height past each of its edges, so a pan finds them. */
const AHEAD = 0.25;
/** What a tile out of the view adds to its distance from the view's middle (squares): it comes after those in it. */
const OUT_OF_VIEW = 1e9;
/** The most tiles the view touches at its depth: past them it is drawn a depth coarser. */
const VIEW_TILES = 30;
/** The view is drawn at the depth whose texels take no more than this many of the pixels the map is drawn at, so its ground and
 * its shores are read between texels no larger than a pixel; where that asks for more than `VIEW_TILES` tiles, a depth
 * coarser (each halving of a texel costs four times the tiles). */
const TEXEL_PX = 1;

/** A tile asked for: its depth, column and row, whether a stale one is kept, and its distance from the view's middle. */
export interface Wanted { depth: number; x: number; y: number; stale: boolean; far: number }

/** What the tiles hold, for a view to ask of. */
export interface Held { meta: TileMeta; map: MapOf; kept: Map<number, Kept>; stale: Set<number>; inView: Set<number> }

/** Mark the nearest kept ancestor of the tile of `depth` at column `x` and row `y` as asked by view `asked`. */
function keepAncestor(h: Held, depth: number, x: number, y: number, asked: number): void {
  for (let d = depth - 1; d >= h.meta.depths[0]; d--) {
    x >>= 1; y >>= 1;
    const k = h.kept.get(keyOf(d, x, y));
    if (k) { k.asked = asked; return; }
  }
}

/** The tiles of view `v` (the `asked`th): drawn at the depth whose texels take no more than `TEXEL_PX` of the screen's
 * pixels (no more than `VIEW_TILES` of them), its tiles there, at the depth above and at the coarsest, coarse first; then
 * those in view of the depth below, nearest its middle first, as many as the tiles kept have room for, so a zoom in finds
 * them made. Of a view that moves, the coarsest and those in view at its depth alone. The tiles in view at its depth are
 * left in `inView`, and those kept that are asked for marked. */
export function chooseTiles(h: Held, v: View, moving: boolean, asked: number): { depth: number; wanted: Wanted[] } {
  const [d0, d1] = h.meta.depths, sq = h.map.square_depth;
  const tiles = (d: number) => { const s = squaresOf(h.meta, h.map, d); return (Math.ceil(v.w / s) + 1) * (Math.ceil(v.h / s) + 1); };
  // (By the pixels the map is drawn at, map-state.ts `MOST_DRAWN_PX`, not the screen's: a finer tile shows nothing more.)
  let depth = Math.min(Math.max(sq + Math.ceil(Math.log2(Math.max((v.s * Math.min(devicePixelRatio, MOST_DRAWN_PX)) / TEXEL_PX, 1))), d0), d1);
  while (depth > d0 && tiles(depth) > VIEW_TILES) depth--;
  const cx = v.x + v.w / 2, cy = v.y + v.h / 2, wanted: Wanted[] = [];
  h.inView.clear();
  // (The tiles this view asks for, kept or not: the depth below takes the room the others leave.)
  let asks = 0;
  for (const d of new Set(moving ? [d0, depth] : [d0, Math.max(depth - 1, d0), depth])) {
    const s = squaresOf(h.meta, h.map, d), [nx, ny] = across(h.meta, h.map, d), ahead = d === depth && !moving ? AHEAD : 0;
    const range = (from: number, span: number, n: number) => [Math.max(0, Math.floor((from - ahead * span) / s)), Math.min(n - 1, Math.floor((from + span * (1 + ahead)) / s))];
    const [x0, x1] = range(v.x, v.w, nx), [y0, y1] = range(v.y, v.h, ny);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const inside = (x + 1) * s > v.x && x * s < v.x + v.w && (y + 1) * s > v.y && y * s < v.y + v.h;
      if (d === depth && inside) h.inView.add(keyOf(d, x, y));
      const key = keyOf(d, x, y), k = h.kept.get(key);
      asks++;
      if (k) k.asked = asked;
      if (!k || h.stale.has(key)) wanted.push({ depth: d, x, y, stale: k !== undefined, far: (inside ? 0 : OUT_OF_VIEW) + Math.hypot((x + 0.5) * s - cx, (y + 0.5) * s - cy) });
      // A tile in view not kept is drawn from its nearest kept ancestor till it comes: that one is asked too, so it
      // is not let go first (the view would fall back to a coarser tile, then come back).
      if (!k && inside) keepAncestor(h, d, x, y, asked);
    }
  }
  if (depth < d1 && !moving) {
    const d = depth + 1, s = squaresOf(h.meta, h.map, d), [nx, ny] = across(h.meta, h.map, d), below: { x: number; y: number; far: number }[] = [];
    const cover = (from: number, span: number, n: number) => [Math.max(0, Math.floor(from / s)), Math.min(n - 1, Math.floor((from + span) / s))];
    const [x0, x1] = cover(v.x, v.w, nx), [y0, y1] = cover(v.y, v.h, ny);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) below.push({ x, y, far: Math.hypot((x + 0.5) * s - cx, (y + 0.5) * s - cy) });
    for (const { x, y, far } of below.sort((a, b) => a.far - b.far).slice(0, Math.max(0, MOST_TILES - asks))) {
      const key = keyOf(d, x, y), k = h.kept.get(key);
      if (k) k.asked = asked;
      if (!k || h.stale.has(key)) wanted.push({ depth: d, x, y, stale: k !== undefined, far });
    }
  }
  return { depth, wanted };
}

/** The order the tiles asked for are made in: the tiles in view at its depth `depth` come first (where an edit just changed
 * the ground, its tiles there come before those about it); then tiles not kept before those kept stale (which are drawn
 * meanwhile), so a zoom's tiles never wait behind the ground a build changed; then coarse before fine, nearest the view's
 * middle first. */
export function inOrder(wanted: Wanted[], depth: number): Wanted[] {
  const shown = (q: { depth: number; far: number }) => +!(q.depth === depth && q.far < OUT_OF_VIEW);
  return wanted.sort((a, b) => shown(a) - shown(b) || +a.stale - +b.stale || a.depth - b.depth || a.far - b.far);
}
