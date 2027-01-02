// The ground's tiles on the GPU (view/src/ground): made once in workers of their own (tiles-worker.ts) and kept, so the
// world never waits for a picture. What draws asks for the tiles it needs in order (`want`); the workers make them in that
// order, and a request that left the demand is dropped. The tiles a demand names, the nearest kept ancestor of each not
// kept yet, and the coarsest are never let go (ground-keep.ts); stale tiles go first, and recent coarse tiles get a bounded
// preference within the remaining eviction order once `MOST_TILES` are kept. A page of one depth under a rectangle (`pageFor`, ground-page.ts) names, for each tile, the
// finest kept tile that holds it, so a tile not made yet is drawn from its nearest kept ancestor (stretched, softer); past
// it, the page of the coarsest tiles. Each draw reads the page built for its own rectangle. The tiles that came go to the
// GPU one at a time (`upload`), and a tile is had (`has`) once it is there. The page keeps no copy of a tile: after a lost
// context the card's are empty, and it asks for them again (`lost`).
import type { GroundDemand } from './plate-queue';
import { GroundDelivery } from './ground-delivery';
import { Gpu } from './gpu';
import { spend, timed } from './cost';
import { changedGround, fitting, oldestUnpinned, pinKeys } from './ground-keep';
import { NavTiles } from './ground-nav';
import { Pages } from './ground-page';
import { channelNear } from './ground-near';
import type { SamplesOf } from './land-laws';
import { GroundReader, lieOf } from './ground-reads';
import { TileBuilds, TileWorker, layRows } from './ground-build';
import { startWorkers } from './ground-workers';
import { TileTextures, TileUpload } from './ground-upload';
import { Built, GroundOf, GroundPoint, Kept, MOST_TILES, MapOf, NAV_DEPTH_STEPS, NavLie, Page, PlateAt, Squares, TileMeta, keyOf } from './ground-types';

export type { Built, GroundOf, GroundPoint, MapOf, NavLie, PlateAt, Preview, Squares, TileMeta } from './ground-types';
export { NAV_DEPTH_STEPS, NAV_TILES } from './ground-types';

/** Share given to a new tile in the worker cost for its depth. */
const TILE_SAMPLE = 0.2;

export class GroundTiles {
  private workers: TileWorker[];
  private courseId = 0;
  private courses = new Map<number, (points: number[][] | null) => void>();
  /** Called when the drawn ground or shore is rebuilt. */
  courseChanged: () => void = () => {};
  private url: string;
  private kept = new Map<number, Kept>();
  /** The walk's tiles (`navTile`) and what the GPU is sent. */
  private nav: NavTiles;
  private uploads: TileUpload;
  /** The tiles asked for and not kept (or kept stale), in order; those being made. */
  private queue: PlateAt[] = [];
  private queueChanged = false;
  private making = new Set<number>();
  private tileCosts = new Map<number, number>();
  readonly delivery = new GroundDelivery();
  /** The demands made so far, the keys of the tiles the last demand pinned and the tiles it named (`want`). */
  private views = 0;
  private pinned = new Set<number>();
  private demanded: PlateAt[] = [];
  private dispatch: GroundDemand['dispatch'] | null = null;
  private free: number[] = Array.from({ length: MOST_TILES }, (_, k) => MOST_TILES - 1 - k);
  /** The pages built (`pageFor`), and how often the tiles kept changed (`layout`). */
  private pages: Pages;
  private layout = 0;
  /** The rock of each of the terrain's samples (wasm/src/ground.rs `rock`), four 16-bit floats a sample in four planes:
   * the depth of its loose ground and the largest stone its channel moves, m, the slope of its reach and its channel's
   * links; the reflectance of its bed's make; its loose ground's grain; its pores, deposit, height and horizon (view/src/ground/rock.rs). None until a worker made the ground. */
  rock: Uint16Array | null = null;
  /** How many times the rock came whole (the land sends it to the GPU when this moves); and what hears of the rows of
   * samples [from, to) a build laid anew in it since (land-rock.ts `rockLaid`). */
  rockVersion = 0;
  /** The relief follows only the permanent tiles. Detail arriving inside a view
   * changes its material without moving ridges under the pointer. */
  reliefVersion = 0;
  roots(): Kept[] { return [...this.kept.values()].filter(t => t.depth === this.meta.depths[0]); }
  onRows: (rows: [number, number]) => void = () => {};
  private stale = new Set<number>();
  /** The version the preview of edits is drawn over (`previewOver`). */
  private previewed: number;
  private builds: TileBuilds;
  private reader: GroundReader;
  /** Whether tiles that came wait to be sent to the GPU (`upload`). */
  waiting(): boolean { return this.uploads.any(); }

  /** How many times the walk's tiles changed (a tile came or was dropped), which the walk's `version` follows. */
  get navVersion(): number { return this.nav.version; }
  /** How many times a build changed the ground the walk's tiles hold (a tile read in is none). */
  get navEdits(): number { return this.nav.edits; }

  /** `version`: the version of the world's samples `ground` is made of. */
  constructor(source: string, helper: string, wasm: ArrayBuffer, ground: GroundOf, readonly map: MapOf, readonly samples: SamplesOf, readonly meta: TileMeta, version: number, private changed: (affected: ((tile: PlateAt) => boolean) | null) => void, error: (text: string) => void) {
    this.nav = new NavTiles(meta, map, () => this.next());
    this.uploads = new TileUpload(meta);
    this.previewed = NaN;
    this.reader = new GroundReader(meta, map, this.kept);
    this.pages = new Pages(meta, map, this.kept, k => this.uploads.onCard(k.layer) !== undefined);
    this.url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    this.workers = startWorkers(this.url, helper, wasm, ground, {
      error: text => { this.courses.forEach(resolve => resolve(null)); this.courses.clear(); error(text); },
      course: (id, text) => {
        const resolve = this.courses.get(id); this.courses.delete(id);
        if (resolve) { try { resolve((JSON.parse(text) as { points?: number[][] }).points ?? null); } catch { resolve(null); } }
      },
      ready: rock => { if (rock) { this.rock = rock; this.rockVersion++; } this.changed(null); this.next(); },
      tile: m => {
        if (m.nav) { this.nav.took(m.x, m.y, m.data); this.next(); return; }
        const last = this.tileCosts.get(m.depth) ?? m.ms;
        if (m.ms > 0) this.tileCosts.set(m.depth, last + TILE_SAMPLE * (m.ms - last));
        timed('tiles', () => this.took(m.depth, m.x, m.y, m.data, m.gen));
      },
      rebuilt: (first, gen) => this.madeAgain(first, gen),
    });
    this.builds = new TileBuilds(this.workers, version, () => this.previewed);
  }

  /** Ask the drawing's first worker for the current channel course near an outlet. */
  channelCourse(at: [number, number]): Promise<number[][] | null> {
    const id = ++this.courseId;
    return new Promise(resolve => { this.courses.set(id, resolve); this.workers[0].worker.postMessage({ cmd: 'course', id, at }); });
  }

  /** The world built its samples anew from `relief` (`TileBuilds.rebuild`). */
  rebuild(relief: Built | null, now: boolean): void { this.builds.rebuild(relief, now); }

  /** The secondary channel links in this frame. */
  forks(bytes: Uint8Array): void { this.builds.forks(bytes); }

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
    if (first) { this.rebuilt(first.squares, first.rock!, first.rows, gen); this.courseChanged(); }
    this.builds.more();
  }

  private rebuilt(squares: Uint8Array, band: Uint16Array, rows: [number, number], gen: number): void {
    this.builds.told = gen;
    if (this.rock && rows[1] > rows[0]) { layRows(this.rock, band, rows); this.onRows(rows); }
    const version = this.builds.versionAt(gen);
    const affected = changedGround(this.meta, this.map, squares);
    for (const [key, k] of this.kept) {
      if (k.gen >= gen || this.stale.has(key)) continue;
      if (affected(k)) { this.delivery.evicted(key); this.stale.add(key); continue; }
      // A tile over no square the build changed holds the ground of this build too: it is of its version, so the
      // preview of the next edits (of what moved since the version shown) is drawn over it.
      k.gen = gen;
      k.version = version;
      this.uploads.same(k.layer, version);
    }
    this.nav.rebuilt(squares);
    this.changed(affected);
    this.requeue();
  }

  /** Pin the same working set for workers and the GPU. Scheduling never changes what fits. */
  want(demand: GroundDemand): void {
    this.demanded = fitting(this.meta, this.map, demand.keys);
    this.dispatch = demand.dispatch;
    this.requeue();
  }

  /** Rebuilds and context restoration reissue the last admitted set until planning runs again. */
  private requeue(): void {
    this.delivery.want(this.demanded, p => this.made(p), key => this.making.has(key) || this.kept.has(key));
    this.pinned = pinKeys(this.meta, this.kept, this.demanded, ++this.views);
    this.queueChanged = true;
    this.next();
  }

  /** Mean worker time for a tile at this depth, ms. */
  tileCost(p: PlateAt): number { return this.tileCosts.get(p.depth) ?? this.tileCosts.get(p.depth - 1) ?? this.tileCosts.get(p.depth + 1) ?? 1; }

  /** Whether the tile `p` is kept and not stale: made, whether or not it is on the GPU yet (the workers make a tile once). */
  made(p: PlateAt): boolean { return this.kept.has(keyOf(p.depth, p.x, p.y)) && !this.stale.has(keyOf(p.depth, p.x, p.y)); }

  /** Whether the tile `p` is made and on the GPU. */
  has(p: PlateAt): boolean {
    const k = this.kept.get(keyOf(p.depth, p.x, p.y));
    return this.made(p) && !this.uploads.waits(k!.layer);
  }

  /** Whether the card holds the tile `p` right to draw from: made and on it (`has`), or its data of an older build that still shows
   * the world as the screen does (what edits moved since is drawn over it, or nothing moved), till the new one is sent over it, whole. */
  holds(p: PlateAt): boolean {
    if (this.has(p)) return true;
    const k = this.kept.get(keyOf(p.depth, p.x, p.y)), held = k && this.uploads.onCard(k.layer);
    return held !== undefined && (Number.isNaN(this.previewed) || held === this.previewed);
  }

  /** Whether a texel of the tiles `tiles` lies in a pond (a tile not kept holds all: a point no tile holds is read from the coarsest). */
  ponded(tiles: PlateAt[]): boolean { return tiles.some(t => this.kept.get(keyOf(t.depth, t.x, t.y))?.lie.ponded ?? true); }

  /** Whether a point of `window` (m from the map's north-west corner) may lie within a channel's reach of its line, of the tiles `tiles` it reads (ground-near.ts). */
  channelNear(tiles: PlateAt[], window: number[], most: number, reach: (sample: number) => number): boolean {
    return channelNear(this.kept, this.meta, this.map, tiles, window, most, reach);
  }

  /** How many of the tiles last wanted are not there yet, and how many were wanted. */
  lacking(): { lacking: number; wanted: number } { return { lacking: this.demanded.filter(p => !this.has(p)).length, wanted: this.demanded.length }; }

  /** How many times the tiles kept or sent to the GPU changed: a plan made from them is made anew when it moves. */
  get arrivals(): number { return this.layout + this.uploads.uploaded; }
  /** The drawing also needs to see writes of page tables and preview metadata. */
  get contents(): number { return this.layout + this.uploads.written; }

  /** The version of the world's samples every tile last wanted is made of, once all are there; null while some are
   * still to come, a build is still to be handed to the workers, or the tiles the last changed are not yet told. */
  shownVersion(): number | null {
    const { waiting, told, gen, versionOf } = this.builds;
    if (waiting || told !== gen || this.demanded.some(p => !this.has(p))) return null;
    return versionOf.get(gen) ?? null;
  }

  /** The preview of edits (land.ts `preview`) is of what moved since the samples of `version` (NaN: nothing moved): it
   * is drawn over the tiles made of them alone (a tile made since holds what moved). */
  previewOver(version: number): void {
    this.previewed = version;
    this.uploads.previewOver(version);
  }

  /** The tiles kept. */
  count(): number { return this.kept.size; }
  /** The bytes of each worker's core's memory, as it last said. */
  memory(): number[] { return this.workers.map(w => w.memory); }
  /** The threads that share a tile's loops, as the workers last said: of the worker with the most. */
  threads(): number { return Math.max(...this.workers.map(w => w.threads)); }

  /** Ask each worker that is free for the next tile of the queue, the first in need first: a worker is asked for one tile at a
   * time, so an ask is made at the moment its worker is free, from the demand of that moment, and a tile the view left is never
   * made. A tile kept stale comes again on its own layer; another, while a layer is free or can be freed. */
  private next(): void {
    if (!this.workers.some(w => w.ready && !w.busy)) return;
    if (this.queueChanged) {
      this.queue = this.dispatch ? this.dispatch(this.demanded, q => this.made(q)) : this.demanded.filter(q => !this.made(q));
      this.queueChanged = false;
    }
    const known = (q: PlateAt) => this.made(q) || this.making.has(keyOf(q.depth, q.x, q.y));
    for (;;) {
      const w = this.workers.find(v => v.ready && !v.busy);
      if (!w) return;
      this.queue = this.queue.filter(q => !known(q));
      const newMaking = [...this.making].filter(key => !this.kept.has(key)).length;
      const room = this.free.length > newMaking || this.oldest() !== null;
      const k = this.queue.findIndex(q => room || this.kept.has(keyOf(q.depth, q.x, q.y)));
      if (k < 0) {
        // (The walk's tiles are made while the view's queue is empty.)
        const n = this.nav.next();
        if (!n) return;
        w.busy = true;
        w.worker.postMessage({ cmd: 'tile', nav: true, depth: this.map.square_depth + NAV_DEPTH_STEPS, x: n.x, y: n.y, gen: this.builds.gen });
        continue;
      }
      const [t] = this.queue.splice(k, 1);
      const requestKey = keyOf(t.depth, t.x, t.y);
      this.making.add(requestKey);
      spend('ground worker', 1);
      const requested = this.delivery.since(requestKey);
      if (requested !== undefined) spend('ground request worker ms', performance.now() - requested);
      w.busy = true;
      w.worker.postMessage({ cmd: 'tile', depth: t.depth, x: t.x, y: t.y, gen: this.builds.gen });
    }
  }

  /** The eviction candidate that the last demand did not pin (none of the coarsest). */
  private oldest(): Kept | null { return oldestUnpinned(this.meta, this.kept, this.pinned, this.stale, this.views); }

  /** After a lost context the card's tiles are empty: forget them and ask for those last wanted again. */
  lost(): void {
    this.kept.clear();
    this.reliefVersion++;
    this.delivery.clear();
    this.layout++;
    this.reader.changed();
    this.stale.clear();
    this.uploads.reset();
    this.free = Array.from({ length: MOST_TILES }, (_, k) => MOST_TILES - 1 - k);
    this.requeue();
  }

  /** Keep the tile that came (made of the ground's version `gen`), on its own layer where it is kept stale, else on a
   * free layer or on the oldest's. A tile made again over ground that changed tells the map which squares to draw anew. */
  private took(depth: number, x: number, y: number, data: Uint16Array, gen: number): void {
    this.queueChanged = true;
    const key = keyOf(depth, x, y), had = this.kept.get(key);
    this.making.delete(key);
    if (gen === this.builds.gen) this.stale.delete(key);
    else this.stale.add(key);
    let layer = had ? had.layer : this.free.pop();
    if (layer === undefined) {
      const old = this.oldest();
      if (old) {
        const oldKey = keyOf(old.depth, old.x, old.y);
        this.delivery.evicted(oldKey);
        this.kept.delete(oldKey);
        this.stale.delete(oldKey);
        this.uploads.release(old.layer);
        layer = old.layer;
      }
    }
    if (layer !== undefined) {
      const version = this.builds.versionAt(gen);
      this.kept.set(keyOf(depth, x, y), { depth, x, y, layer, asked: this.views, gen, version, lie: lieOf(this.meta, data, this.map, this.samples, depth, x, y) });
      if (this.demanded.some(p => keyOf(p.depth, p.x, p.y) === key)) this.pinned.add(key);
      this.layout++;
      this.reader.changed();
      if (depth === this.meta.depths[0]) this.reliefVersion++;
      this.send(layer, data);
      // The rebuild already invalidated every dependent plate, and `upload` marks those drawn since. A replacement root
      // becoming available does not change unrelated fine plates a second time.
      this.changed(null);
    }
    // A tile of an older build (made by another worker while the first told what the new build changed) is stale: the
    // map asks for it again, else nothing would till its next plan.
    if (gen !== this.builds.gen) this.requeue();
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
    this.uploads.send(layer, data, [...this.kept.values()].find(t => t.layer === layer));
  }

  /** The page of the tiles at `depth` under the rectangle `under` (ground-page.ts `Pages`), naming only tiles that are on the GPU:
   * the same page, not a new one, while the tiles it names did not change. */
  pageFor(depth: number, under: Squares): Page { return this.pages.for(depth, under, this.arrivals); }

  /** The tile to send next: the first of the demand in view, else the first of the demand. */
  uploadChoice(visible: (tile: PlateAt) => boolean): { layer?: number; visible: boolean } | null {
    if (!this.uploads.any()) return null;
    let first: number | undefined, onScreen: number | undefined;
    for (const p of this.demanded) {
      const key = keyOf(p.depth, p.x, p.y), held = this.kept.get(key);
      if (!held || this.stale.has(key) || !this.uploads.waits(held.layer)) continue;
      if (onScreen === undefined && visible(p)) onScreen = held.layer;
      first ??= held.layer;
    }
    return { layer: onScreen ?? first, visible: onScreen !== undefined };
  }

  /** Send a tile whole. The bytes sent (0: nothing to send). A tile made again marks the plates that read it as it replaces
   * the data on the card (a version of places drew some from that). */
  upload(gpu: Gpu, layer?: number): number {
    return this.uploads.sendTile(gpu, layer, (depth, x, y, again) => {
      const key = keyOf(depth, x, y);
      this.delivery.uploaded(key);
      if (again) this.changed(t => keyOf(t.depth, t.x, t.y) === key);
    });
  }

  /** The debug sampler asks for the oldest dependency holding up the pending view. */
  blocker(tiles: PlateAt[], now: number) {
    let oldest = Infinity, reason = '', tile: PlateAt | null = null;
    for (const t of tiles) {
      if (this.has(t)) continue;
      const key = keyOf(t.depth, t.x, t.y), since = this.delivery.since(key) ?? now;
      if (since >= oldest) continue;
      oldest = since;
      tile = t;
      reason = this.made(t) ? 'upload' : this.making.has(key) ? 'worker' : this.delivery.since(key) !== undefined ? 'queued' : 'capacity';
    }
    return tile && { depth: tile.depth, x: tile.x, y: tile.y, reason, age_ms: Math.round(now - oldest) };
  }

  /** The textures the land program reads (land.wgsl) for `page`, made on `gpu` and the page and numbers sent as they change. */
  textures(gpu: Gpu, page: Page, treeSlot?: number): TileTextures { return this.uploads.textures(gpu, page, treeSlot); }

  stop(gpu: Gpu | null): void {
    this.builds.stop();
    this.courses.forEach(resolve => resolve(null)); this.courses.clear();
    this.workers.forEach(w => w.worker.terminate());
    URL.revokeObjectURL(this.url);
    this.uploads.stop(gpu);
  }
}
