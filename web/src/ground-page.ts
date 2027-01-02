// The page of the tiles: for each tile of one depth under a rectangle of the map, and for each of the coarsest, the layer
// of the finest kept tile that holds it, as land.wgsl `pages` reads it.
import { Kept, MapOf, Page, Squares, TileMeta, across, keyOf, squaresOf } from './ground-types';

/** Pages kept at most by `Pages` (a draw of a plate and the screen's own read different ones). */
const PAGES_KEPT = 8;
/** The texels of a page's head (`Page`). */
const PAGE_HEAD = 2;

/** The tile window under `under`, clamped to the map. */
function pageWindow(meta: TileMeta, map: MapOf, depth: number, under: Squares): Squares {
  const [nx, ny] = across(meta, map, depth), s = squaresOf(meta, map, depth);
  const range = (from: number, to: number, n: number) => [Math.max(0, Math.floor(from / s)), Math.min(n - 1, Math.floor(to / s))];
  const [x0, x1] = range(under[0], under[2], nx), [y0, y1] = range(under[1], under[3], ny);
  return [x0, y0, Math.max(x1 - x0 + 1, 0), Math.max(y1 - y0 + 1, 0)];
}

/** The page at `depth`: each tile in `window`, then each of the coarsest, names its finest usable kept layer, or -1. */
function buildPage(meta: TileMeta, map: MapOf, kept: Map<number, Kept>, usable: (k: Kept) => boolean, depth: number, window: Squares): Page {
  const [d0] = meta.depths, [cw, ch] = across(meta, map, d0), [x0, y0, w, h] = window;
  const wide = Math.max(w, cw, PAGE_HEAD), data = new Float32Array(4 * wide * (1 + h + ch)).fill(-1);
  data.set([x0, y0, w, h, d0, cw, ch, 0]);
  // Of the tile of depth `d` at column `x` and row `y`, the layer of the finest kept tile that holds it.
  const chain = (d: number, x: number, y: number, at: number) => {
    for (; d >= d0; d--, x >>= 1, y >>= 1) {
      const k = kept.get(keyOf(d, x, y));
      if (k && usable(k)) {
        // A page selects both the atlas layer and its coordinate system. An
        // ancestor has its own origin even when just one child needs it.
        data.set([k.layer, d, x, y], at);
        return;
      }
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

/** The pages built for a map's tiles `kept`, by the depth and tile window each answers: asked again while the tiles kept did
 * not change (`layout`), or after they changed and the page is the same, the same page comes back, not a new one. */
export class Pages {
  private built = new Map<string, { page: Page; layout: number }>();
  /** `usable`: whether a tile kept may be named (it is on the GPU). */
  constructor(private meta: TileMeta, private map: MapOf, private kept: Map<number, Kept>, private usable: (k: Kept) => boolean) {}

  /** The page at `depth` under `under` as the tiles are at `layout` (a number that moves with every change of them). */
  for(depth: number, under: Squares, layout: number): Page {
    const window = pageWindow(this.meta, this.map, depth, under), key = `${depth},${window.join()}`, had = this.built.get(key);
    if (had?.layout === layout) return had.page;
    const page = buildPage(this.meta, this.map, this.kept, this.usable, depth, window), same = had && samePage(had.page, page) ? had.page : page;
    this.built.delete(key);
    this.built.set(key, { page: same, layout });
    if (this.built.size > PAGES_KEPT) this.built.delete(this.built.keys().next().value!);
    return same;
  }
}
