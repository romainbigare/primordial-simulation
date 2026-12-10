// The page of the tiles: for each tile of the depth the view is drawn at about the view, and for each of the coarsest,
// the layer of the finest kept tile that holds it and of the one kept before that, as land.wgsl `pages` reads them.
import type { View } from './map';
import { Kept, MapOf, Page, TileMeta, across, keyOf, squaresOf } from './ground-types';

/** The page of the tiles (`buildPage`) covers the view and this share of its width and height past each of its edges:
 * the nearest picture about the view (map-rings.ts `RINGS`, twice its width) is drawn from the view's tiles too. */
const PAGE_AHEAD = 0.5;
/** The texels of a page's head (`Page`). */
const PAGE_HEAD = 2;

/** The layer page `p` shows at the tile of its depth at column `x` and row `y`: from its window, else from its
 * coarsest tile that holds it. */
function shownAt(p: Page, x: number, y: number): number {
  const [x0, y0, w, h] = p.window, up = p.depth - p.d0;
  const at = x >= x0 && y >= y0 && x < x0 + w && y < y0 + h ? (1 + y - y0) * p.across + x - x0 : (1 + h + Math.min(y >> up, p.coarse[1] - 1)) * p.across + Math.min(x >> up, p.coarse[0] - 1);
  return p.data[4 * at];
}

/** The page at `depth` (drawn from the tiles `kept`) about view `v`: for each of its tiles in its window about the view
 * (`PAGE_AHEAD`), then for each of the coarsest, the layer of the finest kept tile that holds it and of the one kept
 * before that (its nearest kept ancestor), -1 for none. */
export function buildPage(meta: TileMeta, map: MapOf, kept: Map<number, Kept>, depth: number, v: View | null): Page {
  const [d0] = meta.depths, [nx, ny] = across(meta, map, depth), [cw, ch] = across(meta, map, d0), s = squaresOf(meta, map, depth);
  const range = (from: number, span: number, n: number) => (v ? [Math.max(0, Math.floor((from - PAGE_AHEAD * span) / s)), Math.min(n - 1, Math.floor((from + span * (1 + PAGE_AHEAD)) / s))] : [0, n - 1]);
  const [x0, x1] = range(v?.x ?? 0, v?.w ?? 0, nx), [y0, y1] = range(v?.y ?? 0, v?.h ?? 0, ny);
  const w = Math.max(x1 - x0 + 1, 0), h = Math.max(y1 - y0 + 1, 0), wide = Math.max(w, cw, PAGE_HEAD), data = new Float32Array(4 * wide * (1 + h + ch)).fill(-1);
  data.set([x0, y0, w, h, d0, cw, ch, 0]);
  // Of the tile of depth `d` at column `x` and row `y`, the layers of the finest kept tile that holds it and of the
  // kept one before that.
  const chain = (d: number, x: number, y: number, at: number) => {
    for (let shown = false; d >= d0; d--, x >>= 1, y >>= 1) {
      const k = kept.get(keyOf(d, x, y));
      if (!k) continue;
      data[at + +shown] = k.layer;
      if (shown) return;
      shown = true;
    }
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) chain(depth, x0 + x, y0 + y, 4 * ((1 + y) * wide + x));
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) chain(d0, x, y, 4 * ((1 + h + y) * wide + x));
  return { depth, d0, window: [x0, y0, w, h], coarse: [cw, ch], across: wide, data };
}

/** Whether page `page` is the page `was` (same depth, width, window and layers). */
export function samePage(was: Page | null, page: Page): boolean {
  return !!was && was.depth === page.depth && was.across === page.across && was.window.every((c, k) => c === page.window[k]) && was.data.every((c, k) => c === page.data[k]);
}

/** Whether `page` shows another layer than page `before` anywhere in view `v`. */
export function showsOtherThan(meta: TileMeta, map: MapOf, page: Page, before: Page | null, v: View | null): boolean {
  if (!v || !before || before.depth !== page.depth) return true;
  const [nx, ny] = across(meta, map, page.depth), s = squaresOf(meta, map, page.depth), clip = (c: number, n: number) => Math.min(Math.max(Math.floor(c / s), 0), n - 1);
  for (let y = clip(v.y, ny); y <= clip(v.y + v.h, ny); y++) {
    for (let x = clip(v.x, nx); x <= clip(v.x + v.w, nx); x++) if (shownAt(page, x, y) !== shownAt(before, x, y)) return true;
  }
  return false;
}
