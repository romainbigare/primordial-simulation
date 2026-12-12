// The page of the tiles: for each tile of one depth under a rectangle of the map, and for each of the coarsest, the layer
// of the finest kept tile that holds it, as land.wgsl `pages` reads it.
import type { View } from './map';
import { Kept, MapOf, Page, Squares, TileMeta, across, keyOf, squaresOf } from './ground-types';

/** Pages kept at most by `Pages` (a draw of a plate and the screen's own read different ones). */
const PAGES_KEPT = 8;
/** The texels of a page's head (`Page`). */
const PAGE_HEAD = 2;

/** The layer page `p` shows at the tile of its depth at column `x` and row `y`: from its window, else from its
 * coarsest tile that holds it. */
function shownAt(p: Page, x: number, y: number): number {
  const [x0, y0, w, h] = p.window, up = p.depth - p.d0;
  const at = x >= x0 && y >= y0 && x < x0 + w && y < y0 + h ? (1 + y - y0) * p.across + x - x0 : (1 + h + Math.min(y >> up, p.coarse[1] - 1)) * p.across + Math.min(x >> up, p.coarse[0] - 1);
  return p.data[4 * at];
}

/** The page at `depth` (drawn from the tiles `kept`) under the rectangle `under` of the map: for each of its tiles in a
 * window that holds the rectangle, then for each of the coarsest, the layer of the finest kept tile that holds it, -1 for none. */
function buildPage(meta: TileMeta, map: MapOf, kept: Map<number, Kept>, depth: number, under: Squares): Page {
  const [d0] = meta.depths, [nx, ny] = across(meta, map, depth), [cw, ch] = across(meta, map, d0), s = squaresOf(meta, map, depth);
  const range = (from: number, to: number, n: number) => [Math.max(0, Math.floor(from / s)), Math.min(n - 1, Math.floor(to / s))];
  const [x0, x1] = range(under[0], under[2], nx), [y0, y1] = range(under[1], under[3], ny);
  const w = Math.max(x1 - x0 + 1, 0), h = Math.max(y1 - y0 + 1, 0), wide = Math.max(w, cw, PAGE_HEAD), data = new Float32Array(4 * wide * (1 + h + ch)).fill(-1);
  data.set([x0, y0, w, h, d0, cw, ch, 0]);
  // Of the tile of depth `d` at column `x` and row `y`, the layer of the finest kept tile that holds it.
  const chain = (d: number, x: number, y: number, at: number) => {
    for (; d >= d0; d--, x >>= 1, y >>= 1) {
      const k = kept.get(keyOf(d, x, y));
      if (k) { data[at] = k.layer; return; }
    }
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) chain(depth, x0 + x, y0 + y, 4 * ((1 + y) * wide + x));
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) chain(d0, x, y, 4 * ((1 + h + y) * wide + x));
  return { depth, d0, window: [x0, y0, w, h], coarse: [cw, ch], across: wide, data };
}

/** Whether page `page` is the page `was` (same depth, width, window and layers). */
function samePage(was: Page | null, page: Page): boolean {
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

/** The pages built for a map's tiles `kept`, by the depth and rectangle each answers: asked again while the tiles kept did
 * not change (`layout`), or after they changed and the page is the same, the same page comes back, not a new one. */
export class Pages {
  private built = new Map<string, { page: Page; layout: number }>();
  constructor(private meta: TileMeta, private map: MapOf, private kept: Map<number, Kept>) {}

  /** The page at `depth` under `under` as the tiles are at `layout` (a number that moves with every change of them). */
  for(depth: number, under: Squares, layout: number): Page {
    const key = `${depth},${under.join()}`, had = this.built.get(key);
    if (had?.layout === layout) return had.page;
    const page = buildPage(this.meta, this.map, this.kept, depth, under), same = had && samePage(had.page, page) ? had.page : page;
    this.built.delete(key);
    this.built.set(key, { page: same, layout });
    if (this.built.size > PAGES_KEPT) this.built.delete(this.built.keys().next().value!);
    return same;
  }
}
