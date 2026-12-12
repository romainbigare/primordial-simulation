// The ground's tiles on the GPU (view/src/ground): made once in workers of their own (tiles-worker.ts) and kept, so the
// world never waits for a picture. What draws asks for the tiles it needs in the order it needs them (`want`); the workers
// make them in that order, and a request that left the demand is dropped. The tiles a demand names, the nearest kept
// ancestor of each that is not kept yet, and the coarsest are never let go (ground-keep.ts); of the rest the tiles
// asked for least lately go first once `MOST_TILES` are kept. A page of the tiles of one depth under a rectangle
// (`pageFor`, ground-page.ts) names, for each, the finest kept tile that holds it, so a tile not made yet is drawn from
// its nearest kept ancestor (stretched, softer), and a new one shows whole at once, with no fade; past it, the page of
// the coarsest tiles. Each draw reads the page built for its own rectangle. The tiles that came go to the GPU one at a
// time (`upload`). The view's own demand (`view`) is drawn at a new depth only once its tiles in view at it came
// (`settle`): till then at the last, so a zoom never shows a whole view of tiles stretched from a coarser depth.
// The page keeps no copy of a tile: after a lost context the card's are empty, and it asks for them again (`lost`).
import { Gpu } from './gpu';
import type { View } from './map';
import { timed } from './cost';
import { chooseTiles, inOrder } from './ground-ask';
import { oldestUnpinned, pinKeys } from './ground-keep';
import { NavTiles } from './ground-nav';
import { Pages, showsOtherThan } from './ground-page';
import { GroundReader, lieOf } from './ground-reads';
import { TileBuilds, TileWorker } from './ground-build';
import { startWorkers } from './ground-workers';
import { TileTextures, TileUpload } from './ground-upload';
import { Built, GroundOf, GroundPoint, Kept, MOST_TILES, MapOf, NAV_DEPTH_STEPS, NavLie, Page, PlateAt, Squares, TileMeta, keyOf, squaresOf } from './ground-types';

export type { Built, GroundOf, GroundPoint, MapOf, NavLie, PlateAt, Preview, Squares, TileMeta } from './ground-types';
export { NAV_DEPTH_STEPS, NAV_TEXEL_BYTES, NAV_TILES } from './ground-types';

/** Tiles asked of each worker at once: it makes the next while the page takes the last. */
const MAKING = 2;
/** The view moves while it is asked for again within this long of the last time, ms (as map-policy.ts `MOVE_REST_MS`): it rests
 * once none comes for this long, and its final tiles are asked for then. */
const TILES_REST_MS = 120;
/** The page of the view's own demand covers the view and this share of its width and height past each of its edges: the
 * nearest picture about the view (map-rings.ts `RINGS`, twice its width) is drawn from the view's tiles too. */
const PAGE_AHEAD = 0.5;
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
  private uploads: TileUpload;
  /** The tiles asked for and not kept (or kept stale), in order; those being made. */
  private queue: PlateAt[] = [];
  private making = new Set<number>();
  /** The demands made so far, and the keys of the tiles the last demand pinned (`want`). */
  private views = 0;
  private pinned = new Set<number>();
  /** The keys of the last view's tiles in view at its own depth (`wanted`). */
  private inView = new Set<number>();
  /** Whether the view moves (`view`), and the timer that finds it at rest. */
  private moving = false;
  private restTimer = 0;
  /** The depth the view is drawn at, and the depth the last view asked for, which it is drawn at once its tiles in
   * view came (`settle`). */
  depth: number;
  private wanted: number;
  private free: number[] = Array.from({ length: MOST_TILES }, (_, k) => MOST_TILES - 1 - k);
  /** The page of the view at the depth it is drawn at (`viewPage`), the pages built (`pageFor`), and how often the tiles
   * kept changed (`layout`). */
  private page: Page | null = null;
  private pages: Pages;
  private layout = 0;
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
  private builds: TileBuilds;
  private reader: GroundReader;
  /** Whether the tiles that came wait to be sent to the GPU, with the page and the tiles' numbers that name them (the
   * map holds them while the view moves, map-frame.ts `hold`): what the GPU holds stays as it was, whole. */
  held = false;
  /** How many times something was sent to the GPU (`textures`): what is drawn from the tiles changed. */
  get written(): number { return this.uploads.written; }
  /** How many times the walk's tiles changed (a tile came or was dropped), which the walk's `version` follows. */
  get navVersion(): number { return this.nav.version; }
  /** How many times a build changed the ground the walk's tiles hold (a tile read in is none). */
  get navEdits(): number { return this.nav.edits; }

  /** `version`: the version of the world's samples `ground` is made of. */
  constructor(source: string, wasm: ArrayBuffer, ground: GroundOf, readonly map: MapOf, readonly meta: TileMeta, version: number, private changed: (shown: boolean) => void, error: (text: string) => void) {
    this.depth = this.wanted = meta.depths[0];
    this.nav = new NavTiles(meta, map, () => this.next());
    this.uploads = new TileUpload(meta);
    this.previewed = version;
    this.reader = new GroundReader(meta, map, this.kept);
    this.pages = new Pages(meta, map, this.kept);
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
      this.uploads.setPreview(k.layer, version === this.previewed);
      this.uploads.numbersChanged();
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

  /** The tiles of view `v` (`chooseTiles`), demanded in the order they are made in; of a view that moves, none made
   * while a tile is being made. */
  private ask(v: View): void {
    const moving = this.moving;
    this.last = v;
    const { depth, wanted } = chooseTiles({ meta: this.meta, map: this.map, kept: this.kept, inView: this.inView }, v, moving);
    this.demand(inOrder(wanted, depth), !(moving && this.making.size > 0));
    this.wanted = depth;
    this.settle();
    this.swap();
    this.next();
  }

  /** The tiles `keys` are wanted, in this order: they, and what stands in place of those not kept yet, are pinned (never
   * let go); the workers make those not kept, or kept stale, in this order. */
  want(keys: PlateAt[]): void {
    this.demand(keys, true);
    this.next();
  }

  /** Pin what the demand `keys` needs (`pinKeys`), and queue the tiles of it to make where `queued`. */
  private demand(keys: PlateAt[], queued: boolean): void {
    this.pinned = pinKeys(this.meta, this.kept, keys, ++this.views);
    this.queue = queued ? keys.filter(q => !this.has(q)) : [];
  }

  /** Whether the tile `p` is kept and not stale. */
  has(p: PlateAt): boolean {
    const key = keyOf(p.depth, p.x, p.y);
    return this.kept.has(key) && !this.stale.has(key);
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
    for (const k of this.kept.values()) if (!this.uploads.holds(k.layer)) this.uploads.setPreview(k.layer, k.version === version);
    this.uploads.numbersChanged();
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

  /** Ask the workers for the next tiles of the queue, up to `MAKING` each at once (the least busy first): a tile kept
   * stale comes again on its own layer; another, while a layer is free or can be freed. */
  private next(): void {
    const known = (q: PlateAt) => this.has(q) || this.making.has(keyOf(q.depth, q.x, q.y));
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

  /** The tile asked for least lately that the last demand did not pin (none of the coarsest). */
  private oldest(): Kept | null { return oldestUnpinned(this.meta, this.kept, this.pinned); }

  /** After a lost context the card's tiles are empty: forget them and ask for the view's again. */
  lost(): void {
    this.kept.clear();
    this.layout++;
    this.reader.changed();
    this.stale.clear();
    this.uploads.reset();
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
      if (old) { this.kept.delete(keyOf(old.depth, old.x, old.y)); this.stale.delete(keyOf(old.depth, old.x, old.y)); this.uploads.release(old.layer); layer = old.layer; }
    }
    if (layer !== undefined) {
      const version = this.builds.versionAt(gen);
      this.kept.set(keyOf(depth, x, y), { depth, x, y, layer, asked: this.views, gen, version, lie: lieOf(this.meta, data) });
      this.pinned.add(key);
      this.layout++;
      this.reader.changed();
      // (A tile made again in view waits for the rest in view: its layer keeps the old ground till then.)
      if (had && this.seen(depth, x, y)) this.hold(layer, data);
      else this.send(layer, data);
      this.swap();
      const before = this.page;
      this.settle();
      this.changed(showsOtherThan(this.meta, this.map, this.page!, before, this.last) || (had !== undefined && this.seen(depth, x, y)));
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
    this.uploads.send(layer, data, [...this.kept.values()].find(t => t.layer === layer), this.previewed);
  }

  /** Hold the tile `data` made again for `layer` back till the rest in view came (`swap`). */
  private hold(layer: number, data: Uint16Array): void { this.uploads.hold(layer, data, () => { this.swap(true); this.changed(true); }); }

  /** Send the tiles held back to the GPU together once no tile in view is stale any more (or `now`, or once they
   * waited `SWAP_MOST_MS`). */
  private swap(now = false): void {
    this.uploads.swap(now, () => [...this.inView].some(k => this.stale.has(k) || this.making.has(k)), (layer, data) => this.send(layer, data));
  }

  /** Whether the tile of `depth` at column `x` and row `y` lies in the last view. */
  private seen(depth: number, x: number, y: number): boolean {
    const v = this.last, s = squaresOf(this.meta, this.map, depth);
    return v !== null && (x + 1) * s > v.x && x * s < v.x + v.w && (y + 1) * s > v.y && y * s < v.y + v.h;
  }

  /** The page of the tiles at `depth` under the rectangle `under` (ground-page.ts `Pages`): the same page, not a new one,
   * while the tiles it names did not change. */
  pageFor(depth: number, under: Squares): Page { return this.pages.for(depth, under, this.layout); }

  /** The page of the view at the depth it is drawn at, about the view (`PAGE_AHEAD`; the whole map before the first view). */
  viewPage(): Page {
    const v = this.last, whole: Squares = [0, 0, this.map.w, this.map.h];
    return this.pageFor(this.depth, v ? [v.x - PAGE_AHEAD * v.w, v.y - PAGE_AHEAD * v.h, v.x + (1 + PAGE_AHEAD) * v.w, v.y + (1 + PAGE_AHEAD) * v.h] : whole);
  }

  /** The view's page, made anew where the tiles changed. */
  private makePage(): void { this.page = this.viewPage(); }

  /** Send the next tile that came to `gpu`; false where none waits. */
  upload(gpu: Gpu): boolean { return this.uploads.sendOne(gpu); }

  /** The textures the land program reads (land.wgsl) for `page`, sent to `gpu` as they change. Where the tiles are not
   * `held`, those that came are all sent first. */
  textures(gpu: Gpu, page: Page): TileTextures {
    if (!this.held) while (this.uploads.sendOne(gpu));
    return this.uploads.textures(gpu, page, this.held);
  }

  stop(gpu: Gpu | null): void {
    this.builds.stop();
    this.workers.forEach(w => w.worker.terminate());
    URL.revokeObjectURL(this.url);
    this.uploads.stop(gpu);
  }
}