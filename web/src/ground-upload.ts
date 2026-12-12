// What the tiles send to the GPU: the three planes of each tile that came (an atlas of layers, one tile a `send`), the
// pages that name the layers (one texture for each shape of page) and each layer's tile (its depth, column and row),
// written as they change. The page keeps no copy of a tile.
import { Gpu, Texture } from './gpu';
import { Kept, MOST_TILES, Page, PLANE_A, PLANE_B, PLANE_C, TileMeta } from './ground-types';

/** Pages (shapes of page) kept on the GPU at most, each its own texture: the pages of a draw are not all one size. */
const PAGE_SHAPES = 8;

/** What the land program reads (land.wgsl): the tiles' three planes, the page and each layer's tile. */
export interface TileTextures { atlas: Texture; areas: Texture; others: Texture; pages: Texture; page: Page; tiles: Texture }

export class TileUpload {
  /** Tiles come, not yet whole on the GPU, with the rows of each already sent. */
  private come: { layer: number; data: Uint16Array; rows: number }[] = [];
  /** Of each layer: its tile's depth, column and row; then whether it is made of the samples the preview
   * of edits is drawn over. */
  private numbers = new Float32Array(2 * 4 * MOST_TILES);
  private numbersDue = true;
  /** The texture of each shape of page (`across` x rows) with the page it holds: the land reads its window by it. */
  private pages = new Map<string, { t: Texture; page: Page | null }>();
  private atlas: Texture | null = null;
  private areas: Texture | null = null;
  private others: Texture | null = null;
  private tilesTex: Texture | null = null;
  /** How many times something was sent to the GPU: what is drawn from the tiles changed. */
  written = 0;

  constructor(private meta: TileMeta) {}

  /** Send the tile `data` that came to the GPU on `layer` at the next draw, with its numbers (`k`: the tile kept on the layer;
   * `previewed`: the version the preview of edits is drawn over). */
  send(layer: number, data: Uint16Array, k: Kept | undefined, previewed: number): void {
    this.come.push({ layer, data, rows: 0 });
    if (k) {
      this.numbers.set([k.depth, k.x, k.y], 4 * layer);
      this.numbers[4 * (MOST_TILES + layer)] = +(k.version === previewed);
    }
    this.numbersDue = true;
  }

  /** Whether the tile on `layer` is made of the samples the preview of edits is drawn over (`numbersChanged` follows). */
  setPreview(layer: number, on: boolean): void { this.numbers[4 * (MOST_TILES + layer)] = +on; }

  /** The numbers of the layers changed: they are sent at the next draw. */
  numbersChanged(): void { this.numbersDue = true; }

  /** Whether the tile for `layer` came and is not on the GPU yet. */
  waits(layer: number): boolean { return this.come.some(c => c.layer === layer); }

  /** Whether any tile came and is not on the GPU yet. */
  any(): boolean { return this.come.length > 0; }

  /** The tile for `layer` is let go (the layer is used for another tile). */
  release(layer: number): void { this.come = this.come.filter(c => c.layer !== layer); }

  /** The card's tiles are empty (a lost context): none come, every layer's numbers are zero. */
  reset(): void {
    this.come = [];
    this.numbers.fill(0);
    this.numbersDue = true;
  }

  /** Make the tiles' textures on `gpu` where there are none, each layer of the three atlases written once (with zeros): a card gives a
   * layer its memory at its first write, so no first write of a tile lands in the middle of a gesture. */
  private make(gpu: Gpu): void {
    if (this.atlas) return;
    const side = this.meta.size + 2 * this.meta.gutter, zero = new Uint16Array(side * side * Math.max(PLANE_A, PLANE_B, PLANE_C));
    this.atlas = gpu.texture('tiles', side, side, 'rgba16float', MOST_TILES);
    this.areas = gpu.texture('tiles', side, side, 'rgba16float', MOST_TILES);
    this.others = gpu.texture('tiles', side, side, 'rg16float', MOST_TILES);
    this.tilesTex = gpu.texture('tiles', MOST_TILES, 2, 'rgba32float');
    for (let layer = 0; layer < MOST_TILES; layer++) {
      gpu.write(this.atlas, zero.subarray(0, side * side * PLANE_A), 0, layer);
      gpu.write(this.areas, zero.subarray(0, side * side * PLANE_B), 0, layer);
      gpu.write(this.others, zero.subarray(0, side * side * PLANE_C), 0, layer);
    }
  }

  /** Send the layers' numbers where they changed. */
  private sendNumbers(gpu: Gpu): void {
    if (!this.numbersDue) return;
    gpu.write(this.tilesTex!, this.numbers);
    this.numbersDue = false;
    this.written++;
  }

  /** Send the tiles that came to `gpu` (their three planes, in bands of rows, then the layers' numbers) up to `limit` bytes, a row at
   * least: a tile larger than that goes up over several jobs and is on the card (`waits`) only when its last row is. The bytes sent. */
  sendBands(gpu: Gpu, limit: number): number {
    if (!this.come.length) return 0;
    this.make(gpu);
    const side = this.meta.size + 2 * this.meta.gutter, perRow = side * (PLANE_A + PLANE_B + PLANE_C) * 2, planes = [[this.atlas!, 0, PLANE_A], [this.areas!, PLANE_A, PLANE_B], [this.others!, PLANE_A + PLANE_B, PLANE_C]] as const;
    let sent = 0;
    while (this.come.length && sent < limit) {
      const c = this.come[0], rows = Math.min(side - c.rows, Math.max(1, Math.floor((limit - sent) / perRow)));
      for (const [t, first, width] of planes) gpu.writeBox(t, c.data.subarray(first * side * side + c.rows * side * width, first * side * side + (c.rows + rows) * side * width), [0, c.rows, side, rows], 0, c.layer);
      c.rows += rows;
      sent += rows * perRow;
      if (c.rows === side) this.come.shift();
    }
    this.written++;
    this.sendNumbers(gpu);
    return sent;
  }

  /** The textures the land program reads for `page`, sent to `gpu` as they change (the tiles that came are sent by
   * `sendBands`). */
  textures(gpu: Gpu, page: Page): TileTextures {
    this.make(gpu);
    const shape = `${page.across}x${1 + page.window[3] + page.coarse[1]}`;
    let held = this.pages.get(shape);
    if (held) this.pages.delete(shape);
    else {
      const first = this.pages.keys().next();
      if (this.pages.size >= PAGE_SHAPES && !first.done) { gpu.drop(this.pages.get(first.value)!.t); this.pages.delete(first.value); }
      held = { t: gpu.texture('tiles', page.across, 1 + page.window[3] + page.coarse[1], 'rgba32float'), page: null };
    }
    this.pages.set(shape, held);
    if (held.page !== page) { gpu.write(held.t, page.data); held.page = page; this.written++; }
    this.sendNumbers(gpu);
    return { atlas: this.atlas!, areas: this.areas!, others: this.others!, pages: held.t, page, tiles: this.tilesTex! };
  }

  /** Let go of the textures on `gpu`. */
  stop(gpu: Gpu | null): void {
    if (gpu) for (const t of [this.atlas, this.areas, this.others, this.tilesTex, ...[...this.pages.values()].map(p => p.t)]) if (t) gpu.drop(t);
  }
}
