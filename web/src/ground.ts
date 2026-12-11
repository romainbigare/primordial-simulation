// The ground's tiles on the GPU (view/src/ground): made once in workers of their own (tiles-worker.ts) and kept, so the
// world never waits for a picture. The view asks for the tiles about it at its depth, those of the depth above and the
// coarsest, coarse before fine and nearest its middle first (ground-ask.ts); a request that left the view is dropped; the tiles
// drawn least lately go first once `MOST_TILES` are kept. A page of the tiles of the depth the view is drawn at about the
// view (ground-page.ts) names, for each, the finest kept tile that holds it and the one before it, so a tile not
// made yet is drawn from its nearest kept ancestor (stretched, softer), and a new one fades in over that one; past it,
// the page of the coarsest tiles. The view is drawn at a new depth
// only once its tiles in view at it came (`settle`): till then at the last, so a zoom never shows a whole view of
// tiles stretched from a coarser depth, nor the ground of one depth and then of another. The coarsest tiles are kept always.
// The page keeps no copy of a tile: after a lost context the card's are empty, and it asks for them again (`lost`).
import { Gpu } from './gpu';
import type { View } from './map';
import { timed } from './cost';
import { Wanted, chooseTiles, inOrder } from './ground-ask';
import { NavTiles } from './ground-nav';
import { buildPage, samePage, showsOtherThan } from './ground-page';
import { GroundReader, lieOf } from './ground-reads';
import { TileBuilds, TileWorker } from './ground-build';
import { startWorkers } from './ground-workers';
import { TileTextures, TileUpload } from './ground-upload';
import { Built, GroundOf, GroundPoint, Kept, MOST_TILES, MapOf, NAV_DEPTH_STEPS, NavLie, Page, TileMeta, keyOf, squaresOf } from './ground-types';

export type { Built, GroundOf, GroundPoint, MapOf, NavLie, Preview, TileMeta } from './ground-types';
export { NAV_DEPTH_STEPS, NAV_TEXEL_BYTES, NAV_TILES } from './ground-types';

/** A new tile fades in over the one before it over this long, ms. */
export const TILE_FADE_MS = 250;
/** Tiles asked of each worker at once: it makes the next while the page takes the last. */
const MAKING = 2;
/** The view moves while it is asked for again within this long of the last time, ms (as map-policy.ts `MOVE_REST_MS`): it rests
 * once none comes for this long, and its final tiles are asked for then. */
const TILES_REST_MS = 120;
/** Lay into the rock `rock`, in place, the band of rows `rows` [from, to) of samples from `band` (wasm/src/ground.rs
 * `rock_rows`: of each of the four planes those rows in turn). */
function layRows(rock: Uint16Array, band: Uint16Array, [from, to]: [number, number]): void {
  if (to <= from) return;
  const plane = rock.length / 4, rows = band.length / 4;
  for (let p = 0; p < 4; p++) rock.set(band.subarray(p * rows, (p + 1) * rows), p * plane + (rows / (to - from)) * from);
}

export class GroundTiles {
  private workers: TileWorker[];
  private url: string;
  private kept = new Map<number, Kept>();
  /** The walk's tiles (`navTile`) and what the GPU is sent. */
  private nav: NavTiles;
  private upload: TileUpload;
  /** The tiles the view asks for and has not, in order; those being made. */
  private queue: Wanted[] = [];
  private making = new Set<number>();
  /** The views asked so far, and the keys of the last one's tiles in view at its own depth (`wanted`). */
  private views = 0;
  private inView = new Set<number>();
  /** Whether the view moves (`view`), and the timer that finds it at rest. */
  private moving = false;
  private restTimer = 0;
  /** The depth the view is drawn at, and the depth the last view asked for, which it is drawn at once its tiles in
   * view came (`settle`). */
  depth: number;
  private wanted: number;
  private free: number[] = Array.from({ length: MOST_TILES }, (_, k) => MOST_TILES - 1 - k);
  private page: Page | null = null;
  /** The last view asked for, to ask again after a lost context. */
  private last: View | null = null;
  /** The rock of each of the terrain's samples (wasm/src/ground.rs `rock`), four 16-bit floats a sample in four planes:
   * the depth of its loose ground and the largest stone its channel moves, m, the slope of its reach and its channel's
   * links; the reflectance of its bed's make; its loose ground's grain; its pores and the deposit on it
   * (view/src/ground/rock.rs); none until a worker made the ground. */
  rock: Uint16Array | null = null;
  /** How many times the rock came whole (the land sends it to the GPU when this moves); and what hears of the rows of
   * samples [from, to) a build laid anew in it since (land-rock.ts `rockLaid`). */
  rockVersion = 0;
  onRows: (rows: [number, number]) => void = () => {};
  private stale = new Set<number>();
  /** The version the preview of edits is drawn over (`previewOver`). */
  private previewed: number;
  private start = performance.now();
  private lastCame = -Infinity;
  private builds: TileBuilds;
  private reader: GroundReader;
  /** Whether a new tile fades in (else it shows at once): the map says so, and lets none fade while its card is too
   * slow to draw a frame at each step of a fade (map-frame.ts `drawGpu`). */
  fades = true;
  /** Whether the tiles that came wait to be sent to the GPU, with the page and the tiles' numbers that name them (the
   * map holds them while the view moves, map-frame.ts `hold`): what the GPU holds stays as it was, whole. */
  held = false;
  /** How many times something was sent to the GPU (`textures`): what is drawn from the tiles changed. */
  get written(): number { return this.upload.written; }
  /** How many times the walk's tiles changed (a tile came or was dropped), which the walk's `version` follows. */
  get navVersion(): number { return this.nav.version; }
  /** How many times a build changed the ground the walk's tiles hold (a tile read in is none). */
  get navEdits(): number { return this.nav.edits; }

  /** `version`: the version of the world's samples `ground` is made of. */
  constructor(source: string, wasm: ArrayBuffer, ground: GroundOf, readonly map: MapOf, readonly meta: TileMeta, version: number, private changed: (shown: boolean) => void, error: (text: string) => void) {
    this.depth = this.wanted = meta.depths[0];
    this.nav = new NavTiles(meta, map, () => this.next());
    this.upload = new TileUpload(meta);
    this.previewed = version;
    this.reader = new GroundReader(meta, map, this.kept);
    this.makePage();
    this.url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    this.workers = startWorkers(this.url, wasm, ground, {
      error,
      ready: rock => { if (rock) { this.rock = rock; this.rockVersion++; } this.changed(true); this.next(); },
      tile: m => { if (m.nav) { this.nav.took(m.x, m.y, m.data); this.next(); } else timed('tiles', () => this.took(m.depth, m.x, m.y, m.data, m.gen)); },
      rebuilt: (first, gen) => this.madeAgain(first, gen),
    });
    this.builds = new TileBuilds(this.workers, version, () => this.previewed);
  }

  /** The world built its samples anew from `relief` (`TileBuilds.rebuild`). */
  rebuild(relief: Built | null, now: boolean): void { this.builds.rebuild(relief, now); }

  /** The levels of the world's ponds' liquid (`TileBuilds.stand`). */
  stand(levels: Float32Array): void {
    this.reader.stand(levels);
    this.builds.stand(levels);
  }

  /** A worker made the ground of the ground's version `gen` again: the first's answer (`first`) brings the rows of the
   * rock it changed, laid in place, and each tile kept of an older version over a square whose tiles changed (`squares`,
   * a byte a square row by row) is stale, asked for again and drawn until it comes. The build or the levels waiting are
   * handed once all did. */
  private madeAgain(first: { squares: Uint8Array; rock?: Uint16Array; rows: [number, number] } | null, gen: number): void {
    this.builds.made();
    if (first) this.rebuilt(first.squares, first.rock!, first.rows, gen);
    this.builds.more();
  }

  private rebuilt(squares: Uint8Array, band: Uint16Array, rows: [number, number], gen: number): void {
    this.builds.told = gen;
    if (this.rock && rows[1] > rows[0]) { layRows(this.rock, band, rows); this.onRows(rows); }
    const version = this.builds.versionAt(gen);
    for (const [key, k] of this.kept) {
      if (k.gen >= gen || this.stale.has(key)) continue;
      const s = squaresOf(this.meta, this.map, k.depth), x0 = Math.floor(k.x * s), y0 = Math.floor(k.y * s);
      const x1 = Math.min(Math.ceil((k.x + 1) * s), this.map.w), y1 = Math.min(Math.ceil((k.y + 1) * s), this.map.h);
      let changed = false;
      for (let y = y0; y < y1 && !changed; y++) for (let x = x0; x < x1 && !changed; x++) changed = squares[y * this.map.w + x] === 1;
      if (changed) { this.stale.add(key); continue; }
      // A tile over no square the build changed holds the ground of this build too: it is of its version, so the
      // preview of the next edits (of what moved since the version shown) is drawn over it.
      k.gen = gen;
      k.version = version;
      this.upload.setPreview(k.layer, version === this.previewed);
      this.upload.numbersChanged();
    }
    this.nav.rebuilt(squares);
    this.changed(true);
    if (this.last) this.ask(this.last);
  }

  /** The view moved to `v` (or is asked for again): while it keeps moving, the tiles of the depth it is drawn at in view
   * are asked for only when no tile is being made, the nearest depth kept showing stretched till they come (the depths a
   * zoom passes through are never asked for), and what is queued but not begun is dropped when the view goes on; once it
   * rests (`TILES_REST_MS`) the tiles it rests at are asked for (`ask`). */
  view(v: View): void {
    this.moving = true;
    clearTimeout(this.restTimer);
    this.restTimer = window.setTimeout(() => { this.moving = false; if (this.last) this.ask(this.last); }, TILES_REST_MS);
    this.ask(v);
  }

  /** The tiles of view `v` (`chooseTiles`), queued in the order they are made in; of a view that moves, none while a tile
   * is being made. */
  private ask(v: View): void {
    const moving = this.moving;
    this.last = v;
    const { depth, wanted } = chooseTiles({ meta: this.meta, map: this.map, kept: this.kept, stale: this.stale, inView: this.inView }, v, moving, ++this.views);
    this.queue = moving && this.making.size > 0 ? [] : inOrder(wanted, depth);
    this.wanted = depth;
    this.settle();
    this.swap();
    this.next();
  }

  /** Draw the view at the depth it asked for (`wanted`) once its tiles in view there came; the page made anew (about
   * the view, at the depth drawn). */
  private settle(): void {
    if (this.wanted !== this.depth && ![...this.inView].some(k => !this.kept.has(k))) this.depth = this.wanted;
    this.makePage();
  }

  /** The version of the world's samples every tile in view at its own depth is made of, once all came; null while
   * some are still to come, a build is still to be handed to the workers, or the tiles the last changed are not yet
   * told. */
  shownVersion(): number | null {
    const { waiting, told, gen, versionOf } = this.builds;
    if (waiting || told !== gen) return null;
    for (const k of this.inView) if (!this.kept.has(k) || this.stale.has(k)) return null;
    return versionOf.get(gen) ?? null;
  }

  /** The preview of edits (land.ts `preview`) is of what moved since the samples of `version` (NaN: nothing moved): it
   * is drawn over the tiles made of them alone (a tile made since holds what moved). */
  previewOver(version: number): void {
    this.previewed = version;
    for (const k of this.kept.values()) if (!this.upload.holds(k.layer)) this.upload.setPreview(k.layer, k.version === version);
    this.upload.numbersChanged();
  }

  /** The tiles in view at its own depth still to come. */
  toCome(): number { let n = 0; for (const k of this.inView) if (!this.kept.has(k)) n++; return n; }
  /** The tiles in view at its own depth, come or not. */
  inViewCount(): number { return this.inView.size; }
  /** The tiles kept. */
  count(): number { return this.kept.size; }
  /** The tile at the place (x, y) in squares at the depth the view is drawn at: its depth, column and row. */
  tileAt(x: number, y: number): [number, number, number] { const s = squaresOf(this.meta, this.map, this.depth); return [this.depth, Math.floor(x / s), Math.floor(y / s)]; }
  /** The bytes of each worker's core's memory, as it last said. */
  memory(): number[] { return this.workers.map(w => w.memory); }
  /** Whether a tile still fades in at `now` (performance.now, ms). */
  fading(now: number): boolean { return this.fades && now - this.start - this.lastCame < TILE_FADE_MS; }

  /** Ask the workers for the next tiles of the queue, up to `MAKING` each at once (the least busy first): a tile kept
   * stale comes again on its own layer; another, while a layer is free or can be freed. */
  private next(): void {
    const known = (q: { depth: number; x: number; y: number }) => { const key = keyOf(q.depth, q.x, q.y); return (this.kept.has(key) && !this.stale.has(key)) || this.making.has(key); };
    for (;;) {
      const w = this.workers.filter(v => v.ready && v.making < MAKING).sort((a, b) => a.making - b.making)[0];
      if (!w) return;
      this.queue = this.queue.filter(q => !known(q));
      const newMaking = [...this.making].filter(key => !this.kept.has(key)).length;
      const room = this.free.length > newMaking || this.oldest() !== null;
      const k = this.queue.findIndex(q => room || this.kept.has(keyOf(q.depth, q.x, q.y)));
      if (k < 0) {
        // (The walk's tiles are made while the view's queue is empty.)
        const n = this.nav.next();
        if (!n) return;
        w.making++;
        w.worker.postMessage({ cmd: 'tile', nav: true, depth: this.map.square_depth + NAV_DEPTH_STEPS, x: n.x, y: n.y, gen: this.builds.gen });
        continue;
      }
      const [t] = this.queue.splice(k, 1);
      this.making.add(keyOf(t.depth, t.x, t.y));
      w.making++;
      w.worker.postMessage({ cmd: 'tile', depth: t.depth, x: t.x, y: t.y, gen: this.builds.gen });
    }
  }

  /** The tile the last views asked for least lately that the last did not ask for (none of the coarsest). */
  private oldest(): Kept | null {
    let best: Kept | null = null;
    for (const k of this.kept.values()) if (k.asked < this.views && k.depth > this.meta.depths[0] && (!best || k.asked < best.asked)) best = k;
    return best;
  }

  /** After a lost context the card's tiles are empty: forget them and ask for the view's again. */
  lost(): void {
    this.kept.clear();
    this.reader.changed();
    this.stale.clear();
    this.upload.reset();
    this.free = Array.from({ length: MOST_TILES }, (_, k) => MOST_TILES - 1 - k);
    this.makePage();
    if (this.last) this.ask(this.last);
  }

  /** Keep the tile that came (made of the ground's version `gen`), on its own layer where it is kept stale, else on a
   * free layer or on the oldest's. Only a tile that changes what the view shows draws the map anew and fades in: one
   * ahead of the view, or under finer tiles kept, is kept for later. */
  private took(depth: number, x: number, y: number, data: Uint16Array, gen: number): void {
    const key = keyOf(depth, x, y), had = this.kept.get(key);
    this.making.delete(key);
    if (gen === this.builds.gen) this.stale.delete(key);
    else this.stale.add(key);
    let layer = had ? had.layer : this.free.pop();
    if (layer === undefined) {
      const old = this.oldest();
      if (old) { this.kept.delete(keyOf(old.depth, old.x, old.y)); this.stale.delete(keyOf(old.depth, old.x, old.y)); this.upload.release(old.layer); layer = old.layer; }
    }
    if (layer !== undefined) {
      const came = performance.now() - this.start;
      const version = this.builds.versionAt(gen);
      this.kept.set(keyOf(depth, x, y), { depth, x, y, layer, came: had ? had.came : came, asked: this.views, gen, version, lie: lieOf(this.meta, data) });
      this.reader.changed();
      // (A tile made again in view waits for the rest in view: its layer keeps the old ground till then.)
      if (had && this.seen(depth, x, y)) this.hold(layer, data);
      else this.send(layer, data);
      this.swap();
      const before = this.page;
      this.settle();
      // A tile that takes a stale one's place shows at once, with no fade (the ground under it barely moved), so a
      // playing world's builds do not keep the map drawing frame after frame.
      const shown = showsOtherThan(this.meta, this.map, this.page!, before, this.last) || (had !== undefined && this.seen(depth, x, y));
      if (shown && !had) this.lastCame = came;
      this.changed(shown);
    }
    // A tile of an older build (made by another worker while the first told what the new build changed) is stale: the
    // view asks for it again, else nothing would till the view moves.
    if (gen !== this.builds.gen && this.last) this.ask(this.last);
    else this.next();
  }

  /** The walk's tile of the square at column `x` and row `y` (`NavTiles.tile`). */
  navTile(x: number, y: number, ask = true): NavLie | null { return this.nav.tile(x, y, ask); }

  /** The depth of the liquid standing over the point (x, y) (`GroundReader.liquidAt`). */
  liquidAt(x: number, y: number): number | null { return this.reader.liquidAt(x, y); }

  /** The ground at the point (x, y) as the land program reads it (`GroundReader.groundAt`). */
  groundAt(x: number, y: number): GroundPoint | null { return this.reader.groundAt(x, y); }

  /** The ground at the point (x, y) of the coarsest tiles (`GroundReader.coarseAt`). */
  coarseAt(x: number, y: number): GroundPoint | null { return this.reader.coarseAt(x, y); }

  /** The tile `groundAt` reads the point (x, y) from (`GroundReader.readsOf`). */
  readsOf(x: number, y: number): Kept | null { return this.reader.readsOf(x, y); }

  /** How many times what `groundAt` answers changed (a tile kept, the levels). */
  get liquidVersion(): number { return this.reader.liquidVersion; }

  /** The ponds' levels `groundAt` reads (a new array each time they change, `stand`). */
  get pondLevels(): Float32Array { return this.reader.levels; }

  /** Send the tile `data` that came to the GPU on `layer` at the next draw, with its numbers. */
  private send(layer: number, data: Uint16Array): void {
    this.upload.send(layer, data, [...this.kept.values()].find(t => t.layer === layer), this.previewed);
  }

  /** Hold the tile `data` made again for `layer` back till the rest in view came (`swap`). */
  private hold(layer: number, data: Uint16Array): void { this.upload.hold(layer, data, () => { this.swap(true); this.changed(true); }); }

  /** Send the tiles held back to the GPU together once no tile in view is stale any more (or `now`, or once they
   * waited `SWAP_MOST_MS`). */
  private swap(now = false): void {
    this.upload.swap(now, () => [...this.inView].some(k => this.stale.has(k) || this.making.has(k)), (layer, data) => this.send(layer, data));
  }

  /** Whether the tile of `depth` at column `x` and row `y` lies in the last view. */
  private seen(depth: number, x: number, y: number): boolean {
    const v = this.last, s = squaresOf(this.meta, this.map, depth);
    return v !== null && (x + 1) * s > v.x && x * s < v.x + v.w && (y + 1) * s > v.y && y * s < v.y + v.h;
  }

  /** The page at the depth the view is drawn at (`buildPage`), sent to the GPU at the next draw where it changed. */
  private makePage(): void {
    const page = buildPage(this.meta, this.map, this.kept, this.depth, this.last);
    if (samePage(this.page, page)) return;
    this.page = page;
    this.upload.pageChanged();
  }

  /** The textures the land program reads (land.wgsl), sent to `gpu` as they change. */
  textures(gpu: Gpu): TileTextures {
    const now = performance.now() - this.start;
    return this.upload.textures(gpu, this.page!, this.held, this.fades ? null : t => this.faded(t), now);
  }

  /** End at `now` (ms since the tiles started) the fade of every tile still fading in: a frame drawn with no fade shows
   * each whole, and a later frame that fades (the map drawn at the screen's pixels again) must not show the tile it
   * replaced once more. */
  private faded(now: number): void {
    for (const k of this.kept.values()) {
      if (now - k.came >= TILE_FADE_MS) continue;
      k.came = now - TILE_FADE_MS;
      this.upload.setCame(k.layer, k.came);
      this.upload.numbersChanged();
    }
    this.lastCame = Math.min(this.lastCame, now - TILE_FADE_MS);
  }

  stop(gpu: Gpu | null): void {
    this.builds.stop();
    this.workers.forEach(w => w.worker.terminate());
    URL.revokeObjectURL(this.url);
    this.upload.stop(gpu);
  }
}