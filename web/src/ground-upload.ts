// What the tiles send to the GPU: the three planes of each tile that came (an atlas of layers), the page that names the
// layers and each layer's tile (its depth, column, row and when it came), written as they change. The page keeps no copy of
// a tile: what the card holds stays as it was while the map holds the sending back (`held`).
import { Gpu, Texture } from './gpu';
import { Kept, MOST_TILES, Page, PLANE_A, PLANE_B, PLANE_C, TileMeta } from './ground-types';

/** Tiles made again after an edit, that take the place of stale ones in view, are held back till every stale tile in
 * view came, then sent to the GPU together, so the map never shows the old ground and the new side by side in
 * rectangles; but no longer than this, ms, so a slow worker never keeps the old ground drawn for long. */
const SWAP_MOST_MS = 4000;

/** What the land program reads (land.wgsl): the tiles' three planes, the page and each layer's tile, and the time since
 * the tiles started, ms. */
export interface TileTextures { atlas: Texture; areas: Texture; others: Texture; pages: Texture; page: Page; tiles: Texture; now: number }

export class TileUpload {
  /** Tiles come, not yet on the GPU. */
  private come: { layer: number; data: Uint16Array }[] = [];
  /** Of each layer: its tile's depth, column, row and when it came; then whether it is made of the samples the preview
   * of edits is drawn over. */
  private numbers = new Float32Array(2 * 4 * MOST_TILES);
  private numbersDue = true;
  private pageDue = true;
  /** Tiles made again that take the place of stale ones in view, held back (`hold`), with when the first was held (ms)
   * and the timer that sends them at the latest. */
  private held = new Map<number, { layer: number; data: Uint16Array }>();
  private heldFrom = 0;
  private heldTimer = 0;
  /** The page the GPU holds: the land reads its window by it. */
  private pageSent: Page | null = null;
  private atlas: Texture | null = null;
  private areas: Texture | null = null;
  private others: Texture | null = null;
  private pages: Texture | null = null;
  private tilesTex: Texture | null = null;
  /** How many times something was sent to the GPU: what is drawn from the tiles changed. */
  written = 0;

  constructor(private meta: TileMeta) {}

  /** Send the tile `data` that came to the GPU on `layer` at the next draw, with its numbers (`k`: the tile kept on the layer;
   * `previewed`: the version the preview of edits is drawn over). */
  send(layer: number, data: Uint16Array, k: Kept | undefined, previewed: number): void {
    this.come.push({ layer, data });
    if (k) {
      this.numbers.set([k.depth, k.x, k.y, k.came], 4 * layer);
      this.numbers[4 * (MOST_TILES + layer)] = +(k.version === previewed);
    }
    this.numbersDue = true;
  }

  /** Whether the tile on `layer` is made of the samples the preview of edits is drawn over (`numbersChanged` follows). */
  setPreview(layer: number, on: boolean): void { this.numbers[4 * (MOST_TILES + layer)] = +on; }

  /** When the tile on `layer` came, ms since the tiles started (`numbersChanged` follows). */
  setCame(layer: number, came: number): void { this.numbers[4 * layer + 3] = came; }

  /** The numbers of the layers changed: they are sent at the next draw. */
  numbersChanged(): void { this.numbersDue = true; }

  /** The page changed: it is sent at the next draw. */
  pageChanged(): void { this.pageDue = true; }

  /** Whether the tile for `layer` is held back. */
  holds(layer: number): boolean { return this.held.has(layer); }

  /** The tile held back for `layer` is let go. */
  release(layer: number): void { this.held.delete(layer); }

  /** Hold the tile `data` made again for `layer` back; `due` is told once `SWAP_MOST_MS` passed. */
  hold(layer: number, data: Uint16Array, due: () => void): void {
    if (!this.held.size) {
      this.heldFrom = performance.now();
      this.heldTimer = window.setTimeout(due, SWAP_MOST_MS);
    }
    this.held.set(layer, { layer, data });
  }

  /** Send the tiles held back with `send` once nothing is `waiting` for (or `now`, or once they waited `SWAP_MOST_MS`). */
  swap(now: boolean, waiting: () => boolean, send: (layer: number, data: Uint16Array) => void): void {
    if (!this.held.size) return;
    if (waiting() && !now && performance.now() - this.heldFrom < SWAP_MOST_MS) return;
    clearTimeout(this.heldTimer);
    for (const t of this.held.values()) send(t.layer, t.data);
    this.held.clear();
  }

  /** The card's tiles are empty (a lost context): none come, none are held, every layer's numbers are zero. */
  reset(): void {
    this.held.clear();
    clearTimeout(this.heldTimer);
    this.come = [];
    this.numbers.fill(0);
    this.numbersDue = true;
  }

  /** The textures the land program reads, sent to `gpu` as they change, for `page`. While `frozen` what the GPU holds is
   * returned as it was. Where no tile fades in (`fadeEnd`), the fade of every tile still fading in ends at `now` first
   * (`fadeEnd`'s own, which tells `setCame`). */
  textures(gpu: Gpu, page: Page, frozen: boolean, fadeEnd: ((now: number) => void) | null, now: number): TileTextures {
    const side = this.meta.size + 2 * this.meta.gutter, n = side * side;
    this.atlas ??= gpu.texture('tiles', side, side, 'rgba16float', MOST_TILES);
    this.areas ??= gpu.texture('tiles', side, side, 'rgba16float', MOST_TILES);
    this.others ??= gpu.texture('tiles', side, side, 'rg16float', MOST_TILES);
    this.tilesTex ??= gpu.texture('tiles', MOST_TILES, 2, 'rgba32float');
    if (frozen && this.pages && this.pageSent) return { atlas: this.atlas, areas: this.areas, others: this.others, pages: this.pages, page: this.pageSent, tiles: this.tilesTex, now };
    if (this.come.length) this.written++;
    for (const c of this.come) {
      gpu.write(this.atlas, c.data.subarray(0, PLANE_A * n), 0, c.layer);
      gpu.write(this.areas, c.data.subarray(PLANE_A * n, (PLANE_A + PLANE_B) * n), 0, c.layer);
      gpu.write(this.others, c.data.subarray((PLANE_A + PLANE_B) * n, (PLANE_A + PLANE_B + PLANE_C) * n), 0, c.layer);
    }
    this.come = [];
    if (this.pageDue) {
      const rows = 1 + page.window[3] + page.coarse[1];
      if (this.pages?.w !== page.across || this.pages.h !== rows) { if (this.pages) gpu.drop(this.pages); this.pages = gpu.texture('tiles', page.across, rows, 'rgba32float'); }
      gpu.write(this.pages, page.data);
      this.pageSent = page;
      this.pageDue = false;
      this.written++;
    }
    fadeEnd?.(now);
    if (this.numbersDue) { gpu.write(this.tilesTex, this.numbers); this.numbersDue = false; this.written++; }
    return { atlas: this.atlas, areas: this.areas, others: this.others, pages: this.pages!, page: this.pageSent!, tiles: this.tilesTex, now };
  }

  /** Let go of the textures on `gpu`. */
  stop(gpu: Gpu | null): void {
    clearTimeout(this.heldTimer);
    if (gpu) for (const t of [this.atlas, this.areas, this.others, this.pages, this.tilesTex]) if (t) gpu.drop(t);
  }
}
