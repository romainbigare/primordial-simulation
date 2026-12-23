// What the tiles send to the GPU: the three planes of each tile that came (an atlas of layers, whole tiles), the
// pages that name the layers (one per deferred reader or immediate page size) and each layer's tile (its depth, column and row),
// written as they change. The page keeps no copy of a tile.
import { Gpu, Texture } from './gpu';
import { BOOK, spend } from './cost';
import { Kept, MOST_TILES, Page, PLANE_A, PLANE_B, PLANE_C, TileMeta, piecesHeld } from './ground-types';

/** Pages (shapes of page) kept on the GPU at most, each its own texture: the pages of a draw are not all one size. */
const PAGE_SHAPES = 8;
/** Later arrivals may pass a pending tile for this many uploads. */
const TILE_WAIT = 8;

/** What the land program reads (land.wgsl): the tiles' three planes, the page and each layer's tile. */
export interface TileTextures { atlas: Texture; areas: Texture; others: Texture; pages: Texture; page: Page; tiles: Texture }

interface PageTexture { t: Texture; page: Page }

export class TileUpload {
  /** Tiles waiting for an upload, in arrival order, each with the version of the samples it is made of. */
  private come = new Map<number, { data: Uint16Array; queued: number; version: number }>();
  /** Of each layer whose tile is on the card: the version of the samples of the data there (a tile made again waits beside
   * it till it is sent over it, whole). */
  private card = new Map<number, number>();
  /** The version of the samples the preview of edits is drawn over (NaN: nothing moved). */
  private over = NaN;
  private sent = 0;
  /** Only a whole tile upload changes residency. Page and preview writes leave it alone. */
  get uploaded(): number { return this.sent; }
  /** Of each layer: its tile's depth, column and row; then whether it is made of the samples the preview
   * of edits is drawn over. */
  private numbers = new Float32Array(2 * 4 * MOST_TILES);
  private firstDirty = 0;
  private dirtyEnd = MOST_TILES;
  /** The texture of each shape of page (`across` x rows) with the page it holds: the land reads its window by it. */
  private pages = new Map<string, PageTexture>();
  /** Tree decisions can span several frames. Each atlas slot owns its page until the slot is reused, so another
   * window of the same size cannot change which ground the remaining rows of a block read. */
  private treePages = new Map<number, PageTexture>();
  private atlas: Texture | null = null;
  private areas: Texture | null = null;
  private others: Texture | null = null;
  private tilesTex: Texture | null = null;
  /** The layers and the depths of tile written since the atlases were made (`BOOK.groundFirst`: the first write of each is what a card may take long for). */
  private wroteLayers = new Set<number>();
  private wroteDepths = new Set<number>();
  /** How many times something was sent to the GPU: what is drawn from the tiles changed. */
  written = 0;

  constructor(private meta: TileMeta) {}

  /** Send the tile `data` that came to the GPU on `layer` at the next draw, with its numbers (`k`: the tile kept on the layer). */
  send(layer: number, data: Uint16Array, k: Kept | undefined): void {
    this.come.set(layer, { data, queued: this.come.get(layer)?.queued ?? this.sent, version: k?.version ?? NaN });
    if (k) {
      // (A layer given to another place holds nothing of it yet.)
      if ([k.depth, k.x, k.y].some((v, i) => this.numbers[4 * layer + i] !== v)) this.card.delete(layer);
      this.numbers.set([k.depth, k.x, k.y], 4 * layer);
      this.flag(layer, this.card.get(layer) ?? k.version);
    }
    this.markLayer(layer);
  }

  /** The version of the samples of the data the card holds for the tile of `layer` (undefined: it holds none of it). */
  onCard(layer: number): number | undefined { return this.card.get(layer); }

  /** The preview of edits is drawn over the data of the samples of `version` (NaN: nothing moved). */
  previewOver(version: number): void {
    this.over = version;
    for (const [layer, held] of this.card) this.flag(layer, held);
    for (const [layer, tile] of this.come) if (!this.card.has(layer)) this.flag(layer, tile.version);
  }

  /** A build left the ground of the tile on `layer` as it was: its data is of the samples of `version` too. */
  same(layer: number, version: number): void {
    const tile = this.come.get(layer);
    if (tile) tile.version = version;
    else if (this.card.has(layer)) this.card.set(layer, version);
    else return;
    this.flag(layer, version);
  }

  /** Mark whether the preview is drawn over the tile of `layer`, whose data is of `version`, only when it changes. */
  private flag(layer: number, version: number): void {
    const at = 4 * (MOST_TILES + layer), value = +(version === this.over);
    if (this.numbers[at] !== value) { this.numbers[at] = value; this.markLayer(layer); }
  }

  /** Whether the tile for `layer` came and is not on the GPU yet. */
  waits(layer: number): boolean { return this.come.has(layer); }

  /** Whether any tile came and is not on the GPU yet. */
  any(): boolean { return this.come.size > 0; }

  /** The tile for `layer` is let go (the layer is used for another tile). */
  release(layer: number): void { this.come.delete(layer); this.card.delete(layer); }

  /** The card's tiles are empty (a lost context): none come, every layer's numbers are zero. */
  reset(): void {
    this.come.clear();
    this.card.clear();
    this.numbers.fill(0);
    this.firstDirty = 0; this.dirtyEnd = MOST_TILES;
  }

  /** Make the tiles' textures on `gpu` where there are none. */
  private make(gpu: Gpu): void {
    const side = this.meta.size + 2 * this.meta.gutter;
    this.atlas ??= gpu.texture('tiles', side, side, 'rgba16float', MOST_TILES);
    this.areas ??= gpu.texture('tiles', side, side + this.meta.list_rows, 'rgba16float', MOST_TILES);
    this.others ??= gpu.texture('tiles', side, side, 'rg16float', MOST_TILES);
    this.tilesTex ??= gpu.texture('tiles', MOST_TILES, 2, 'rgba32float');
  }

  private markLayer(layer: number): void {
    this.firstDirty = Math.min(this.firstDirty, layer);
    this.dirtyEnd = Math.max(this.dirtyEnd, layer + 1);
  }

  /** One upload covers both rows, even if many preview flags change together. */
  private sendNumbers(gpu: Gpu): number {
    const width = this.dirtyEnd - this.firstDirty;
    if (width <= 0) return 0;
    if (width === MOST_TILES) gpu.write(this.tilesTex!, this.numbers);
    else gpu.writeBox(this.tilesTex!, this.numbers, [this.firstDirty, 0, width, 2]);
    this.firstDirty = MOST_TILES; this.dirtyEnd = 0;
    this.written++;
    return width * (this.numbers.byteLength / MOST_TILES);
  }

  /** Send one tile whole, including its metadata. A tile that has waited takes its turn before later arrivals. */
  sendTile(gpu: Gpu, preferred?: number, sent?: (depth: number, x: number, y: number, again: boolean) => void): number {
    const oldest = this.come.keys().next().value;
    if (oldest === undefined) return 0;
    const first = this.come.get(oldest)!;
    const layer = preferred !== undefined && this.sent - first.queued < TILE_WAIT && this.come.has(preferred) ? preferred : oldest;
    const tile = this.come.get(layer)!;
    this.make(gpu);
    this.noteFirst(layer);
    const side = this.meta.size + 2 * this.meta.gutter, planes = [[this.atlas!, 0, PLANE_A], [this.areas!, PLANE_A, PLANE_B], [this.others!, PLANE_A + PLANE_B, PLANE_C]] as const;
    for (const [t, first, width] of planes) gpu.writeBox(t, tile.data.subarray(first * side * side, (first + width) * side * side), [0, 0, side, side], 0, layer);
    // The pieces of line the tile holds, under the second plane (whole rows).
    const rows = piecesHeld(tile.data.length, side);
    if (rows > 0) gpu.writeBox(this.areas!, tile.data.subarray((PLANE_A + PLANE_B + PLANE_C) * side * side), [0, side, side, rows], 0, layer);
    const again = this.card.has(layer);
    this.card.set(layer, tile.version);
    this.flag(layer, tile.version);
    const metadata = this.sendNumbers(gpu);
    this.come.delete(layer);
    sent?.(this.numbers[4 * layer], this.numbers[4 * layer + 1], this.numbers[4 * layer + 2], again);
    this.sent++;
    this.written++;
    return tile.data.byteLength + metadata;
  }

  /** A tile goes to `layer`: the book counts it, and the layer and the depth where they were not written before. */
  private noteFirst(layer: number): void {
    const depth = this.numbers[4 * layer];
    spend(BOOK.groundFirst.tile, 1);
    if (!this.wroteLayers.has(layer)) { this.wroteLayers.add(layer); spend(BOOK.groundFirst.layer, 1); }
    if (!this.wroteDepths.has(depth)) { this.wroteDepths.add(depth); spend(BOOK.groundFirst.depth, 1); }
  }

  /** The textures the land program reads for `page`, sent to `gpu` as they change (the tiles that came are sent by
   * `sendTile`). */
  textures(gpu: Gpu, page: Page, treeSlot?: number): TileTextures {
    this.make(gpu);
    const w = page.across, h = 1 + page.window[3] + page.coarse[1], shape = `${w}x${h}`;
    const held = treeSlot === undefined ? this.pages.get(shape) : this.treePages.get(treeSlot);
    let t = held?.t;
    if (t && (t.w !== w || t.h !== h)) { gpu.drop(t); t = undefined; }
    t ??= gpu.texture('tiles', w, h, 'rgba32float');
    if (held?.page !== page) { gpu.write(t, page.data); this.written++; }
    if (treeSlot !== undefined) this.treePages.set(treeSlot, { t, page });
    else {
      this.pages.delete(shape);
      const first = this.pages.keys().next();
      if (this.pages.size >= PAGE_SHAPES && !first.done) { gpu.drop(this.pages.get(first.value)!.t); this.pages.delete(first.value); }
      this.pages.set(shape, { t, page });
    }
    this.sendNumbers(gpu);
    return { atlas: this.atlas!, areas: this.areas!, others: this.others!, pages: t, page, tiles: this.tilesTex! };
  }

  /** Let go of the textures on `gpu`. */
  stop(gpu: Gpu | null): void {
    if (gpu) for (const t of [this.atlas, this.areas, this.others, this.tilesTex, ...[...this.pages.values(), ...this.treePages.values()].map(p => p.t)]) if (t) gpu.drop(t);
  }
}
