// The ground's tiles on the GPU (tape/src/ground): made once in workers of their own (tiles-worker.ts) and kept, so the
// world never waits for a picture. The view asks for the tiles about it at its depth, those of the depth above and the
// coarsest, coarse before fine and nearest its middle first; a request that left the view is dropped; the tiles drawn
// least lately go first once `MOST_TILES` are kept. A page of the tiles of the depth the view is drawn at about the
// view (`pages`, `PAGE_AHEAD`) names, for each, the finest kept tile that holds it and the one before it, so a tile not
// made yet is drawn from its nearest kept ancestor (stretched, softer), and a new one fades in over that one; past it,
// the page of the coarsest tiles. The view is drawn at a new depth
// only once its tiles in view at it came (`settle`): till then at the last, so a zoom never shows a whole view of
// tiles stretched from a coarser depth, nor the ground of one depth and then of another. The coarsest tiles are kept always.
// The page keeps no copy of a tile: after a lost context the card's are empty, and it asks for them again (`lost`).
import { Gpu, Texture } from './gpu';
import { MOST_DRAWN_PX, type View } from './map';
import { spend, timed } from './cost';
import { unhalf } from './canopy';

/** The tiles of the ground as the core makes them (wasm/src/lib.rs `meta`): texels a side inside the gutter, texels of
 * the gutter along each edge, the depths from the coarsest to the finest, the most steps along each axis by which a
 * texel names its channel's sample, the length its place along its channel is kept modulo, m, numbers of a row of the
 * cells' table (of a cell, of a kind, of its patches' places and of their dead walls), and the reflectance of the walls the cover builds. */
export interface TileMeta { size: number; gutter: number; depths: [number, number]; step_most: number; along_wrap: number; row: number; kind_row: number; place_row: number; dead_row: number; walls: [number, number, number] }
/** Whose ground the tiles are of: a new island's, made from its seed, size, band of latitudes (south, north) and
 * whether its large shape is drawn from the seed (wasm/src/ground.rs `ground`); or a saved world's, the parts its ground
 * is made of (`ground_of_parts`, from the world's worker, `ground_parts`: the relief, terrain, map and laws, not the world). */
export type GroundOf = { seed: number; size: number; band: [number, number]; drawn: boolean } | { parts: ArrayBuffer };
/** The map the tiles are of: squares across and down, metres a square and the depth of a square. */
export interface MapOf { w: number; h: number; cell_m: number; square_depth: number }

/** Tiles kept on the GPU at most: a view touches at most `VIEW_TILES` at its depth and a quarter as many at the one
 * above, and the coarsest; the rest is room for a pan. Each takes 1.1 MB on the card (16 bytes a texel), so 56 take
 * 61 MB. */
const MOST_TILES = 56;
/** The most tiles the view touches at its depth: past them it is drawn a depth coarser. */
const VIEW_TILES = 30;
/** Of a tile, 16-bit floats a texel: the first plane four (the height as two, the wetness index, the signed distance to
 * its channel's line), the second four (that channel's sample, as its step from the texel's own, and one more than the
 * pond the texel lies in; 0: none; how far along its channel's line the texel lies, and its distance to that channel's line without its bends),
 * the third two (the sample of the nearest line of another channel, as the second's, and the distance to it). */
const PLANE_A = 4, PLANE_B = 4, PLANE_C = 2;
/** A new tile fades in over the one before it over this long, ms. */
export const TILE_FADE_MS = 250;
/** The view's tiles are asked for this share of its width and height past each of its edges, so a pan finds them. */
const AHEAD = 0.25;
/** The page of the tiles (`makePage`) covers the view and this share of its width and height past each of its edges:
 * the nearest picture about the view (map.ts `RINGS`, twice its width) is drawn from the view's tiles too. */
const PAGE_AHEAD = 0.5;
/** What a tile out of the view adds to its distance from the view's middle (squares): it comes after those in it. */
const OUT_OF_VIEW = 1e9;
/** The view is drawn at the depth whose texels take no more than this many of the pixels the map is drawn at, so its ground and
 * its shores are read between texels no larger than a pixel; where that asks for more than `VIEW_TILES` tiles, a depth
 * coarser (each halving of a texel costs four times the tiles). */
const TEXEL_PX = 1;
/** Tiles asked of each worker at once: it makes the next while the page takes the last. */
const MAKING = 2;
/** The view moves while it is asked for again within this long of the last time, ms (as map.ts `MOVE_REST_MS`): it rests
 * once none comes for this long, and its final tiles are asked for then. */
const TILES_REST_MS = 120;
/** Cores the page, the world's worker, a tiles' worker and the drawing keep busy. */
const SPARE_CORES = 4;
/** Memory, GB, under which a device (where the browser says how much it has) has no room for a second copy of the ground. */
const TWO_WORKERS_GB = 4;
/** The tiles' workers: two where the browser has cores to spare beside the world's worker and the page (it says how
 * many it has), memory for a second copy of the ground (where it says: `navigator.deviceMemory`, `TWO_WORKERS_GB`) and a
 * pointer that is not a finger's (a screen touched with a finger is a phone's or a tablet's, as detail.ts reads it),
 * else one. Each holds its own copy of the core and of the terrain's samples, which the wasm memory keeps at its peak. */
const WORKERS = (navigator.hardwareConcurrency ?? 1) > SPARE_CORES && ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? Infinity) >= TWO_WORKERS_GB && !matchMedia('(pointer: coarse)').matches ? 2 : 1;
/** While the world plays, the ground's workers make the ground again at most this often, ms: a world at full speed
 * builds its samples every few seconds, each making of the ground takes a worker seconds and every kept tile is made
 * again after it, so a worker would do nothing else, on a core the world's own worker needs; ten years' load moves
 * the ground too little to see between two. */
const REBUILD_EVERY_MS = 30000;
/** A pond's level that moved by less than this since the levels last handed to the workers is not handed again, m:
 * its shore is drawn where it was (tape/src/ground/shore.rs `STAND_STEP_M`). */
const STAND_STEP_M = 0.25;
/** Tiles made again after an edit, that take the place of stale ones in view, are held back till every stale tile in
 * view came, then sent to the GPU together, so the map never shows the old ground and the new side by side in
 * rectangles; but no longer than this, ms, so a slow worker never keeps the old ground drawn for long. */
const SWAP_MOST_MS = 4000;
/** The walk's own tiles (`navTile`, walk-nav.ts) are of the depth this many above a square's: texels of a square's side over
 * 2 to this power (8 m for a 2 km square), the one depth, whatever the view is drawn at, so a body's way never depends on
 * where the page looks. */
export const NAV_DEPTH_STEPS = 8;
/** The walk's tiles kept at most (a tile takes `NAV_TILE_BYTES` of the page's memory: 16 take 12 MB), and asked for at once. */
export const NAV_TILES = 16;
const NAV_ASKED = 8;
/** A tile's key: its depth, row and column, as one number. */
const KEY_ROW = 1 << 12, KEY_DEPTH = KEY_ROW * KEY_ROW;
const keyOf = (depth: number, x: number, y: number) => depth * KEY_DEPTH + y * KEY_ROW + x;

/** A page of the tiles (`makePage`): the depth the view is drawn at and the coarsest; its window at that depth (first
 * column and row, tiles across and down); the coarsest tiles across and down; the texels a row; and its texels, four
 * numbers each, as land.wgsl `pages` reads them: a row of its head (the window, the coarsest depth and its tiles), then
 * of each tile of the window, then under them of each coarsest tile, the two layers. */
export interface Page { depth: number; d0: number; window: [number, number, number, number]; coarse: [number, number]; across: number; data: Float32Array }
/** The texels of a page's head (`Page`). */
const PAGE_HEAD = 2;

/** The layer page `p` shows at the tile of its depth at column `x` and row `y`: from its window, else from its
 * coarsest tile that holds it. */
function shownAt(p: Page, x: number, y: number): number {
  const [x0, y0, w, h] = p.window, up = p.depth - p.d0;
  const at = x >= x0 && y >= y0 && x < x0 + w && y < y0 + h ? (1 + y - y0) * p.across + x - x0 : (1 + h + Math.min(y >> up, p.coarse[1] - 1)) * p.across + Math.min(x >> up, p.coarse[0] - 1);
  return p.data[4 * at];
}

/** A tile kept: its depth, column and row, its layer of the atlas, when it came (ms since the tiles started), the
 * number of the last view that asked for it, and the ground's version (`gen`) and the version of the world's samples
 * it is made of. */
export interface Kept { depth: number; x: number; y: number; layer: number; came: number; asked: number; gen: number; version: number; lie: Lie }
/** What the page reads of a tile on the CPU (`groundAt`), a texel each, the tile's gutter included: the ground's height, m
 * (the tile's two height planes added, as land.wgsl `read_tile` adds them), its wetness index (the first plane's third
 * number, `Tiled.twi`), and the pond the texel lies in (the tile's second plane's pond number; -1: none). The wetness index stays as the half the tile holds it as (`unhalf`
 * reads it), so a tile's copy takes 8 bytes a texel, not 12. */
interface Lie { h: Float32Array; twi: Uint16Array; pond: Int16Array }
/** What the walk reads of a tile of its own depth (`navTile`), a texel each, without the gutter: the ground's height, m, the
 * signed distance to its channel's line, m (`NO_CHANNEL_M` where none reaches), that channel's sample as the tile names it
 * (its step from the texel's own: tape/src/ground/channels.rs `code`; 0: none) and the pond the texel lies in (-1: none);
 * `x` and `y` the tile's column and row, `texel` a texel's side, m. */
export interface NavLie { x: number; y: number; texel: number; h: Float32Array; sd: Float32Array; code: Uint16Array; pond: Int16Array }
/** The bytes a `NavLie` takes: height and distance (4 each), channel and pond (2 each), a texel. */
export const NAV_TEXEL_BYTES = 12;
/** The ground at a point as the page reads it on the CPU (`groundAt`): its height, m, its wetness index, the depth of the
 * liquid standing over it, m, and whether it lies in a pond at all (its depth then follows the ponds' levels). */
export interface GroundPoint { h: number; twi: number; liquid: number; ponded: boolean }
/** The relief the world built its samples from, and the version of those samples (wasm/src/lib.rs `relief`,
 * `ground_version`). */
export interface Built { relief: Uint8Array; version: number }
/** What edits moved the ground since the samples of a version (wasm/src/shown.rs `preview`): the window of the
 * terrain's samples it tells (west column, north row, width, height), that version (`over`), whether it is a part (a
 * paint's: what lies outside its window stays as it was) or whole (nothing moved outside it), and of its samples row by
 * row how far each moved, m, and the depth of its loose ground once the samples are built again, m (`dh` and `loose`
 * are two views of one buffer: neither's `.buffer` is its own). */
export interface Preview { window: [number, number, number, number]; over: number; part: boolean; dh: Float32Array; loose: Float32Array }

/** Lay into the rock `rock`, in place, the band of rows `rows` [from, to) of samples from `band` (wasm/src/ground.rs
 * `rock_rows`: of each of the four planes those rows in turn). */
function layRows(rock: Uint16Array, band: Uint16Array, [from, to]: [number, number]): void {
  if (to <= from) return;
  const plane = rock.length / 4, rows = band.length / 4;
  for (let p = 0; p < 4; p++) rock.set(band.subarray(p * rows, (p + 1) * rows), p * plane + (rows / (to - from)) * from);
}

export class GroundTiles {
  private workers: { worker: Worker; ready: boolean; making: number; memory: number }[] = [];
  private url: string;
  private kept = new Map<number, Kept>();
  /** The walk's tiles kept (`navTile`), each with when it was last read (`navClock`), and the keys asked and not yet come, oldest
   * first; how many times they changed (a tile came or was dropped), which the walk's `version` follows. */
  private navKept = new Map<number, { lie: NavLie; used: number }>();
  private navWanted: { x: number; y: number }[] = [];
  private navMaking = new Set<number>();
  private navClock = 0;
  navVersion = 0;
  /** The tiles the view asks for and has not, in order; those being made. */
  private queue: { depth: number; x: number; y: number }[] = [];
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
  /** Tiles come, not yet on the GPU; the page and the tiles' numbers to send to it. */
  private come: { layer: number; data: Uint16Array }[] = [];
  /** Tiles made again that take the place of stale ones in view, held back till the rest in view came (`swap`), with
   * when the first was held (ms) and the timer that sends them at the latest. */
  private swaps = new Map<number, { layer: number; data: Uint16Array }>();
  private swapsFrom = 0;
  private swapTimer = 0;
  private page: Page | null = null;
  /** The page the GPU holds (`textures`): the land reads its window by it. */
  private pageSent: Page | null = null;
  /** Of each layer: its tile's depth, column, row and when it came; then whether it is made of the samples the preview
   * of edits is drawn over (`previewOver`). */
  private numbers = new Float32Array(2 * 4 * MOST_TILES);
  private pageDue = true;
  private numbersDue = true;
  private atlas: Texture | null = null;
  private areas: Texture | null = null;
  private others: Texture | null = null;
  private pages: Texture | null = null;
  /** The last view asked for, to ask again after a lost context. */
  private last: View | null = null;
  private tilesTex: Texture | null = null;
  /** The rock of each of the terrain's samples (wasm/src/ground.rs `rock`), four 16-bit floats a sample in four planes:
   * the depth of its loose ground and the largest stone its channel moves, m, the slope of its reach and its channel's
   * links; the reflectance of its bed's make; its loose ground's grain; its pores and the deposit on it
   * (tape/src/ground/rock.rs); none until a worker made the ground. */
  rock: Uint16Array | null = null;
  /** How many times the rock came whole (the land sends it to the GPU when this moves); and what hears of the rows of
   * samples [from, to) a build laid anew in it since (land.ts `rockLaid`). */
  rockVersion = 0;
  onRows: (rows: [number, number]) => void = () => {};
  /** The ground's version: how many times the world's samples were built anew and handed to the workers (`rebuild`); a
   * tile made of an older one is stale. The last version whose changed tiles the first worker told (`rebuilt`): till it
   * is the latest, a tile kept may be stale and not yet known to be. The tiles kept that a build changed, drawn until
   * each comes again. */
  private gen = 0;
  private told = 0;
  private stale = new Set<number>();
  /** The workers still making the ground of the last build handed to them: the next waits till none is
   * (`madeAgain`), so a worker never makes a build a newer one would make whole again; and whether that one is to be
   * handed at once. */
  private building = 0;
  private urgent = false;
  /** The relief of the latest build not yet handed to the workers (`rebuild`), when the last was handed, ms, and the
   * timer of the next. */
  private waiting: Built | null = null;
  /** The levels of the ponds' liquid of the latest frame, m, one a pond of the samples (NaN: none; `stand`), and how many
   * times what `groundAt` answers changed (a tile kept, the levels). */
  private levels: Float32Array = new Float32Array(0);
  liquidVersion = 0;
  private depthsKept: number[] = [];
  private depthsAt = -1;
  /** The levels of the ponds' liquid not yet handed to the workers (`stand`), and those handed last, m (NaN: none). */
  private levelsWaiting: Float64Array | null = null;
  private levelsHanded: Float64Array | null = null;
  /** The version of the samples of each ground version handed to the workers (`gen`), and the version the preview of
   * edits is drawn over (`previewOver`). */
  private versionOf = new Map<number, number>();
  private previewed: number;
  private rebuiltAt = -Infinity;
  private rebuildTimer = 0;
  private start = performance.now();
  private lastCame = -Infinity;
  /** Whether a new tile fades in (else it shows at once): the map says so, and lets none fade while its card is too
   * slow to draw a frame at each step of a fade (map.ts `drawGpu`). */
  fades = true;
  /** Whether the tiles that came wait to be sent to the GPU, with the page and the tiles' numbers that name them (the
   * map holds them while the view moves, map.ts `hold`): what the GPU holds stays as it was, whole. */
  held = false;
  /** How many times something was sent to the GPU (`textures`): what is drawn from the tiles changed. */
  written = 0;

  /** `version`: the version of the world's samples `ground` is made of. */
  constructor(source: string, wasm: ArrayBuffer, ground: GroundOf, readonly map: MapOf, readonly meta: TileMeta, version: number, private changed: (shown: boolean) => void, error: (text: string) => void) {
    this.depth = this.wanted = meta.depths[0];
    this.versionOf.set(0, version);
    this.previewed = version;
    this.makePage();
    this.url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    for (let k = 0; k < WORKERS; k++) {
      const w = { worker: new Worker(this.url), ready: false, making: 0, memory: 0 };
      w.worker.onerror = e => error(e.message || 'The worker of the ground\'s tiles failed.');
      w.worker.onmessage = e => {
        const m = e.data as { kind: string; nav?: boolean; depth: number; x: number; y: number; data: Uint16Array; rock?: Uint16Array; rows: [number, number]; text: string; gen: number; squares: Uint8Array; ms: number; memory: number };
        if (m.kind === 'error') return error(m.text);
        if (m.kind === 'ready') { w.ready = true; if (m.rock) { this.rock = m.rock; this.rockVersion++; } this.changed(true); return this.next(); }
        if (m.kind === 'tile') {
          w.making--; w.memory = m.memory; spend('tile ms', m.ms);
          if (m.nav) this.tookNav(m.x, m.y, m.data); else timed('tiles', () => this.took(m.depth, m.x, m.y, m.data, m.gen));
        }
        if (m.kind === 'rebuilt') this.madeAgain(k === 0 ? m : null, m.gen);
      };
      const copy = k === WORKERS - 1 ? wasm : wasm.slice(0);
      // (Only the first sends the rock.)
      w.worker.postMessage({ cmd: 'init', wasm: copy, ground, answer: k === 0 }, [copy]);
      this.workers.push(w);
    }
  }

  /** The world built its samples anew from `relief` (wasm/src/lib.rs `relief`; null: no new build): each worker makes
   * its ground again (`ground_built`), with its shore at the levels its ponds' liquid stands at where they moved
   * (`stand`, `ground_stood`), and the tiles asked after are of it. While the world plays (`now` false) at most once
   * every `REBUILD_EVERY_MS`, of the latest build come; a paused world's ground at once. */
  rebuild(relief: Built | null, now: boolean): void {
    this.waiting = relief ?? this.waiting;
    this.urgent = now;
    clearTimeout(this.rebuildTimer);
    if ((!this.waiting && !this.levelsWaiting) || this.building > 0) return;
    const wait = now ? 0 : this.rebuiltAt + REBUILD_EVERY_MS - performance.now();
    if (wait > 0) { this.rebuildTimer = window.setTimeout(() => this.rebuild(null, true), wait); return; }
    const built = this.waiting, levels = this.levelsWaiting;
    const version = built ? built.version : this.versionOf.get(this.gen) ?? this.previewed;
    this.waiting = this.levelsWaiting = null;
    if (levels) this.levelsHanded = levels.slice();
    this.rebuiltAt = performance.now();
    this.gen++;
    this.building = this.workers.length;
    this.versionOf.set(this.gen, version);
    const own = built !== null && built.relief.byteOffset === 0 && built.relief.byteLength === built.relief.buffer.byteLength;
    this.workers.forEach((w, k) => {
      const last = k === this.workers.length - 1;
      // (The last worker takes the relief and the levels themselves where they are buffers of their own: no copy.)
      const relief = built ? (own && last ? built.relief : built.relief.slice()).buffer : null;
      const stood = levels ? (last ? levels : levels.slice()).buffer : null;
      // (Only the first sends back the rock and the squares changed.)
      w.worker.postMessage({ cmd: 'built', relief, levels: stood, gen: this.gen, answer: k === 0 }, [relief, stood].filter((b): b is ArrayBuffer => b !== null));
    });
  }

  /** The levels of the world's ponds' liquid, m, one a pond of its samples (NaN: one holds none; land.ts `set`, the
   * table's): handed to the workers with the next build where one moved by more than `STAND_STEP_M` since those handed
   * last, or came to hold liquid or holds none any more. */
  stand(levels: Float32Array): void {
    if (levels !== this.levels) { this.levels = levels; this.liquidVersion++; }
    const was = this.levelsHanded;
    const moved = !was || was.length !== levels.length || levels.some((l, p) => Number.isNaN(l) !== Number.isNaN(was[p]) || Math.abs(l - was[p]) > STAND_STEP_M);
    if (!moved) return;
    this.levelsWaiting = Float64Array.from(levels);
  }

  /** A worker made the ground of the ground's version `gen` again: the build waiting is handed once all did. The
   * first's answer (`first`) brings the rows of the rock it changed, laid in place, and each tile kept of an older version over a square whose tiles
   * changed (`squares`, a byte a square row by row) is stale, asked for again and drawn until it comes. The build or the
   * levels waiting are handed once all did. */
  private madeAgain(first: { squares: Uint8Array; rock?: Uint16Array; rows: [number, number] } | null, gen: number): void {
    this.building--;
    if (first) this.rebuilt(first.squares, first.rock!, first.rows, gen);
    if (this.building === 0 && (this.waiting || this.levelsWaiting)) this.rebuild(null, this.urgent);
  }

  private rebuilt(squares: Uint8Array, band: Uint16Array, rows: [number, number], gen: number): void {
    this.told = gen;
    if (this.rock && rows[1] > rows[0]) { layRows(this.rock, band, rows); this.onRows(rows); }
    const version = this.versionOf.get(gen) ?? this.previewed;
    for (const [key, k] of this.kept) {
      if (k.gen >= gen || this.stale.has(key)) continue;
      const s = this.squaresOf(k.depth), x0 = Math.floor(k.x * s), y0 = Math.floor(k.y * s);
      const x1 = Math.min(Math.ceil((k.x + 1) * s), this.map.w), y1 = Math.min(Math.ceil((k.y + 1) * s), this.map.h);
      let changed = false;
      for (let y = y0; y < y1 && !changed; y++) for (let x = x0; x < x1 && !changed; x++) changed = squares[y * this.map.w + x] === 1;
      if (changed) { this.stale.add(key); continue; }
      // A tile over no square the build changed holds the ground of this build too: it is of its version, so the
      // preview of the next edits (of what moved since the version shown) is drawn over it.
      k.gen = gen;
      k.version = version;
      this.numbers[4 * (MOST_TILES + k.layer)] = +(version === this.previewed);
      this.numbersDue = true;
    }
    for (const [key, n] of this.navKept) {
      if (squares[n.lie.y * this.map.w + n.lie.x] !== 1) continue;
      this.navKept.delete(key);
      this.navVersion++;
    }
    this.changed(true);
    if (this.last) this.ask(this.last);
  }

  /** Squares a tile of `depth` spans. */
  private squaresOf(depth: number): number { return this.meta.size / 2 ** (depth - this.map.square_depth); }
  /** Tiles of `depth` across and down the map. */
  private across(depth: number): [number, number] { const s = this.squaresOf(depth); return [Math.ceil(this.map.w / s), Math.ceil(this.map.h / s)]; }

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

  /** The tiles of view `v`: drawn at the depth whose texels take no more than `TEXEL_PX` of the screen's pixels (no
   * more than `VIEW_TILES` of them), its tiles there, at the depth above and at the coarsest, coarse first; then those
   * in view of the depth below, nearest its middle first, as many as the tiles kept have room for, so a zoom in finds
   * them made. Of a view that moves, the coarsest and those in view at its depth alone, and none while a tile is being made. */
  private ask(v: View): void {
    const moving = this.moving;
    this.last = v;
    const [d0, d1] = this.meta.depths, sq = this.map.square_depth;
    const tiles = (d: number) => { const s = this.squaresOf(d); return (Math.ceil(v.w / s) + 1) * (Math.ceil(v.h / s) + 1); };
    // (By the pixels the map is drawn at, map.ts `MOST_DRAWN_PX`, not the screen's: a finer tile shows nothing more.)
    let depth = Math.min(Math.max(sq + Math.ceil(Math.log2(Math.max((v.s * Math.min(devicePixelRatio, MOST_DRAWN_PX)) / TEXEL_PX, 1))), d0), d1);
    while (depth > d0 && tiles(depth) > VIEW_TILES) depth--;
    const cx = v.x + v.w / 2, cy = v.y + v.h / 2, asked = ++this.views, wanted: { depth: number; x: number; y: number; stale: boolean; far: number }[] = [];
    this.inView.clear();
    // (The tiles this view asks for, kept or not: the depth below takes the room the others leave.)
    let asks = 0;
    for (const d of new Set(moving ? [d0, depth] : [d0, Math.max(depth - 1, d0), depth])) {
      const s = this.squaresOf(d), [nx, ny] = this.across(d), ahead = d === depth && !moving ? AHEAD : 0;
      const range = (from: number, span: number, n: number) => [Math.max(0, Math.floor((from - ahead * span) / s)), Math.min(n - 1, Math.floor((from + span * (1 + ahead)) / s))];
      const [x0, x1] = range(v.x, v.w, nx), [y0, y1] = range(v.y, v.h, ny);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const inside = (x + 1) * s > v.x && x * s < v.x + v.w && (y + 1) * s > v.y && y * s < v.y + v.h;
        if (d === depth && inside) this.inView.add(keyOf(d, x, y));
        const key = keyOf(d, x, y), k = this.kept.get(key);
        asks++;
        if (k) k.asked = asked;
        if (!k || this.stale.has(key)) wanted.push({ depth: d, x, y, stale: k !== undefined, far: (inside ? 0 : OUT_OF_VIEW) + Math.hypot((x + 0.5) * s - cx, (y + 0.5) * s - cy) });
        // A tile in view not kept is drawn from its nearest kept ancestor till it comes: that one is asked too, so it
        // is not let go first (the view would fall back to a coarser tile, then come back).
        if (!k && inside) this.keepAncestor(d, x, y, asked);
      }
    }
    if (depth < d1 && !moving) {
      const d = depth + 1, s = this.squaresOf(d), [nx, ny] = this.across(d), below: { x: number; y: number; far: number }[] = [];
      const cover = (from: number, span: number, n: number) => [Math.max(0, Math.floor(from / s)), Math.min(n - 1, Math.floor((from + span) / s))];
      const [x0, x1] = cover(v.x, v.w, nx), [y0, y1] = cover(v.y, v.h, ny);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) below.push({ x, y, far: Math.hypot((x + 0.5) * s - cx, (y + 0.5) * s - cy) });
      for (const { x, y, far } of below.sort((a, b) => a.far - b.far).slice(0, Math.max(0, MOST_TILES - asks))) {
        const key = keyOf(d, x, y), k = this.kept.get(key);
        if (k) k.asked = asked;
        if (!k || this.stale.has(key)) wanted.push({ depth: d, x, y, stale: k !== undefined, far });
      }
    }
    // The tiles in view at its depth come first (where an edit just changed the ground, its tiles there come before
    // those about it); then tiles not kept before those kept stale (which are drawn meanwhile), so a zoom's tiles never
    // wait behind the ground a build changed; then coarse before fine, nearest the view's middle first.
    const shown = (q: { depth: number; far: number }) => +!(q.depth === depth && q.far < OUT_OF_VIEW);
    this.queue = moving && this.making.size > 0 ? [] : wanted.sort((a, b) => shown(a) - shown(b) || +a.stale - +b.stale || a.depth - b.depth || a.far - b.far);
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

  /** Mark the nearest kept ancestor of the tile of `depth` at column `x` and row `y` as asked by view `asked`. */
  private keepAncestor(depth: number, x: number, y: number, asked: number): void {
    for (let d = depth - 1; d >= this.meta.depths[0]; d--) {
      x >>= 1; y >>= 1;
      const k = this.kept.get(keyOf(d, x, y));
      if (k) { k.asked = asked; return; }
    }
  }

  /** The version of the world's samples every tile in view at its own depth is made of, once all came; null while
   * some are still to come, a build is still to be handed to the workers, or the tiles the last changed are not yet
   * told. */
  shownVersion(): number | null {
    if (this.waiting || this.told !== this.gen) return null;
    for (const k of this.inView) if (!this.kept.has(k) || this.stale.has(k)) return null;
    return this.versionOf.get(this.gen) ?? null;
  }

  /** The preview of edits (land.ts `preview`) is of what moved since the samples of `version` (NaN: nothing moved): it
   * is drawn over the tiles made of them alone (a tile made since holds what moved). */
  previewOver(version: number): void {
    this.previewed = version;
    for (const k of this.kept.values()) if (!this.swaps.has(k.layer)) this.numbers[4 * (MOST_TILES + k.layer)] = +(k.version === version);
    this.numbersDue = true;
  }

  /** The tiles in view at its own depth still to come. */
  toCome(): number { let n = 0; for (const k of this.inView) if (!this.kept.has(k)) n++; return n; }
  /** The tiles in view at its own depth, come or not. */
  inViewCount(): number { return this.inView.size; }
  /** The tiles kept. */
  count(): number { return this.kept.size; }
  /** The tile at the place (x, y) in squares at the depth the view is drawn at: its depth, column and row. */
  tileAt(x: number, y: number): [number, number, number] { const s = this.squaresOf(this.depth); return [this.depth, Math.floor(x / s), Math.floor(y / s)]; }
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
        const n = this.navWanted.shift();
        if (!n) return;
        this.navMaking.add(n.y * KEY_ROW + n.x);
        w.making++;
        w.worker.postMessage({ cmd: 'tile', nav: true, depth: this.map.square_depth + NAV_DEPTH_STEPS, x: n.x, y: n.y, gen: this.gen });
        continue;
      }
      const [t] = this.queue.splice(k, 1);
      this.making.add(keyOf(t.depth, t.x, t.y));
      w.making++;
      w.worker.postMessage({ cmd: 'tile', depth: t.depth, x: t.x, y: t.y, gen: this.gen });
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
    this.liquidVersion++;
    this.stale.clear();
    this.come = [];
    this.swaps.clear();
    clearTimeout(this.swapTimer);
    this.free = Array.from({ length: MOST_TILES }, (_, k) => MOST_TILES - 1 - k);
    this.numbers.fill(0);
    this.numbersDue = true;
    this.makePage();
    if (this.last) this.ask(this.last);
  }

  /** Keep the tile that came (made of the ground's version `gen`), on its own layer where it is kept stale, else on a
   * free layer or on the oldest's. Only a tile that changes what the view shows draws the map anew and fades in: one
   * ahead of the view, or under finer tiles kept, is kept for later. */
  private took(depth: number, x: number, y: number, data: Uint16Array, gen: number): void {
    const key = keyOf(depth, x, y), had = this.kept.get(key);
    this.making.delete(key);
    if (gen === this.gen) this.stale.delete(key);
    else this.stale.add(key);
    let layer = had ? had.layer : this.free.pop();
    if (layer === undefined) {
      const old = this.oldest();
      if (old) { this.kept.delete(keyOf(old.depth, old.x, old.y)); this.stale.delete(keyOf(old.depth, old.x, old.y)); this.swaps.delete(old.layer); layer = old.layer; }
    }
    if (layer !== undefined) {
      const came = performance.now() - this.start;
      const version = this.versionOf.get(gen) ?? this.previewed;
      this.kept.set(keyOf(depth, x, y), { depth, x, y, layer, came: had ? had.came : came, asked: this.views, gen, version, lie: this.lieOf(data) });
      this.liquidVersion++;
      // (A tile made again in view waits for the rest in view: its layer keeps the old ground till then.)
      if (had && this.seen(depth, x, y)) this.hold(layer, data);
      else this.send(layer, data);
      this.swap();
      const before = this.page;
      this.settle();
      // A tile that takes a stale one's place shows at once, with no fade (the ground under it barely moved), so a
      // playing world's builds do not keep the map drawing frame after frame.
      const shown = this.showsOtherThan(before) || (had !== undefined && this.seen(depth, x, y));
      if (shown && !had) this.lastCame = came;
      this.changed(shown);
    }
    // A tile of an older build (made by another worker while the first told what the new build changed) is stale: the
    // view asks for it again, else nothing would till the view moves.
    if (gen !== this.gen && this.last) this.ask(this.last);
    else this.next();
  }

  /** The height, wetness index and pond of each texel of the tile `data` (the first plane's first three numbers, the second
   * plane's second). */
  private lieOf(data: Uint16Array): Lie {
    const n = (this.meta.size + 2 * this.meta.gutter) ** 2, h = new Float32Array(n), twi = new Uint16Array(n), pond = new Int16Array(n);
    for (let t = 0; t < n; t++) {
      h[t] = unhalf(data[PLANE_A * t]) + unhalf(data[PLANE_A * t + 1]);
      twi[t] = data[PLANE_A * t + 2];
      pond[t] = Math.floor(unhalf(data[PLANE_A * n + PLANE_B * t + 1]) + 0.5) - 1;
    }
    return { h, twi, pond };
  }

  /** The walk's tile of the square at column `x` and row `y` (`NavLie`, of depth `NAV_DEPTH_STEPS` over a square's): kept
   * least lately read go first once `NAV_TILES` are kept. Null while it is not made; it is asked for then (from where
   * a `navVersion` change tells it came), unless `ask` is false. */
  navTile(x: number, y: number, ask = true): NavLie | null {
    const key = y * KEY_ROW + x, n = this.navKept.get(key);
    if (n) { n.used = ++this.navClock; return n.lie; }
    if (!ask || x < 0 || y < 0 || x >= this.map.w || y >= this.map.h || this.navMaking.has(key) || this.navWanted.some(q => q.x === x && q.y === y)) return null;
    this.navWanted.push({ x, y });
    if (this.navWanted.length > NAV_ASKED) this.navWanted.shift();
    this.next();
    return null;
  }

  /** The walk's tile of square (`x`, `y`) came: its texels inside the gutter, kept, and the tile read least lately dropped
   * if `NAV_TILES` are kept. */
  private tookNav(x: number, y: number, data: Uint16Array): void {
    const key = y * KEY_ROW + x;
    this.navMaking.delete(key);
    this.navKept.set(key, { lie: this.navLieOf(x, y, data), used: ++this.navClock });
    if (this.navKept.size > NAV_TILES) {
      let old = -1;
      for (const [k, n] of this.navKept) if (k !== key && (old < 0 || n.used < this.navKept.get(old)!.used)) old = k;
      this.navKept.delete(old);
    }
    this.navVersion++;
    this.next();
  }

  /** The texels of the tile `data` (tile column `x`, row `y`) the walk reads, the gutter left out (the first plane's height
   * and distance to its channel's line, the second plane's channel and pond). */
  private navLieOf(x: number, y: number, data: Uint16Array): NavLie {
    const { size, gutter } = this.meta, side = size + 2 * gutter, n = side * side;
    const lie: NavLie = { x, y, texel: this.map.cell_m / 2 ** NAV_DEPTH_STEPS, h: new Float32Array(size * size), sd: new Float32Array(size * size), code: new Uint16Array(size * size), pond: new Int16Array(size * size) };
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const t = (j + gutter) * side + i + gutter, o = j * size + i;
      lie.h[o] = unhalf(data[PLANE_A * t]) + unhalf(data[PLANE_A * t + 1]);
      lie.sd[o] = unhalf(data[PLANE_A * t + 3]);
      lie.code[o] = Math.round(unhalf(data[PLANE_A * n + PLANE_B * t]));
      lie.pond[o] = Math.floor(unhalf(data[PLANE_A * n + PLANE_B * t + 1]) + 0.5) - 1;
    }
    return lie;
  }

  /** The depths of the tiles kept, finest first (found again once what `groundAt` answers changed). */
  private keptDepths(): number[] {
    if (this.depthsAt !== this.liquidVersion) {
      this.depthsKept = [...new Set([...this.kept.values()].map(k => k.depth))].sort((a, b) => b - a);
      this.depthsAt = this.liquidVersion;
    }
    return this.depthsKept;
  }

  /** The depth of the liquid standing over the point (x, y), m from the map's north-west corner, as the land program
   * reads it for the animals (lib/land.wgsl `tile_at`, `read_tile`; herd_marks.wgsl `dry_of`), or null where no tile holds
   * the point (the GPU draws it as dry ground then): `groundAt`'s. */
  liquidAt(x: number, y: number): number | null { return this.groundAt(x, y)?.liquid ?? null; }

  /** The ground at the point (x, y), m from the map's north-west corner, as the land program reads it (lib/land.wgsl
   * `tile_at`, `read_tile`): of the finest tile kept that holds the point (`readsOf`, `groundOf`). Null where no tile
   * holds the point. The levels are the latest frame's: the GPU blends the two frames about the moment drawn. */
  groundAt(x: number, y: number): GroundPoint | null {
    const k = this.readsOf(x, y);
    return k ? this.groundOf(k, x, y) : null;
  }

  /** The ground at the point (x, y), m from the map's north-west corner, of the coarsest tiles (kept always), as the GPU
   * reads the ground a flood's level stands on (lib/rock.wgsl `coarse_height`); null before that tile came. A change of
   * what it answers moves `liquidVersion`. */
  coarseAt(x: number, y: number): GroundPoint | null {
    const d = this.meta.depths[0], squares = this.squaresOf(d), cell_m = this.map.cell_m;
    const k = this.kept.get(keyOf(d, Math.floor(x / (squares * cell_m)), Math.floor(y / (squares * cell_m))));
    return k ? this.groundOf(k, x, y) : null;
  }

  /** Of the tile kept `k` at the point (x, y), m: its height and wetness index blended between the four texels about the
   * point, and the depth of the liquid over it: the ponds' highest level over the height, times the share of the blend
   * that lies in a pond. */
  private groundOf(k: Kept, x: number, y: number): GroundPoint {
    const { cell_m, square_depth } = this.map, side = this.meta.size + 2 * this.meta.gutter, last = side - 1;
    const texel = cell_m / 2 ** (k.depth - square_depth), qx = x / texel - (k.x * this.meta.size - this.meta.gutter) - 0.5, qy = y / texel - (k.y * this.meta.size - this.meta.gutter) - 0.5;
    const ix = Math.floor(qx), iy = Math.floor(qy), fx = qx - ix, fy = qy - iy;
    const ax = Math.min(Math.max(ix, 0), last), bx = Math.min(Math.max(ix + 1, 0), last), ay = Math.min(Math.max(iy, 0), last), by = Math.min(Math.max(iy + 1, 0), last);
    const at = [ay * side + ax, ay * side + bx, by * side + ax, by * side + bx], weight = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy];
    let height = 0, twi = 0, share = 0, high = -Infinity;
    for (let c = 0; c < 4; c++) {
      height += weight[c] * k.lie.h[at[c]];
      twi += weight[c] * unhalf(k.lie.twi[at[c]]);
      const pond = k.lie.pond[at[c]], level = pond >= 0 ? this.levels[pond] : NaN;
      if (pond >= 0) share += weight[c];
      if (level > high) high = level;
    }
    return { h: height, twi, liquid: Math.max(high - height, 0) * share, ponded: share > 0 };
  }

  /** The tile `groundAt` reads the point (x, y) from: the finest kept that holds it (a new one each time a tile is made
   * again), none where no tile does. */
  readsOf(x: number, y: number): Kept | null {
    const cell_m = this.map.cell_m;
    for (const d of this.keptDepths()) {
      const squares = this.squaresOf(d), k = this.kept.get(keyOf(d, Math.floor(x / (squares * cell_m)), Math.floor(y / (squares * cell_m))));
      if (k) return k;
    }
    return null;
  }

  /** The ponds' levels `groundAt` reads (a new array each time they change, `stand`). */
  get pondLevels(): Float32Array { return this.levels; }

  /** Send the tile `data` that came to the GPU on `layer` at the next draw, with its numbers. */
  private send(layer: number, data: Uint16Array): void {
    const k = [...this.kept.values()].find(t => t.layer === layer);
    this.come.push({ layer, data });
    if (k) {
      this.numbers.set([k.depth, k.x, k.y, k.came], 4 * layer);
      this.numbers[4 * (MOST_TILES + layer)] = +(k.version === this.previewed);
    }
    this.numbersDue = true;
  }

  /** Hold the tile `data` made again for `layer` back till the rest in view came (`swap`). */
  private hold(layer: number, data: Uint16Array): void {
    if (!this.swaps.size) {
      this.swapsFrom = performance.now();
      this.swapTimer = window.setTimeout(() => { this.swap(true); this.changed(true); }, SWAP_MOST_MS);
    }
    this.swaps.set(layer, { layer, data });
  }

  /** Send the tiles held back to the GPU together once no tile in view is stale any more (or `now`, or once they
   * waited `SWAP_MOST_MS`). */
  private swap(now = false): void {
    if (!this.swaps.size) return;
    const waiting = [...this.inView].some(k => this.stale.has(k) || this.making.has(k));
    if (waiting && !now && performance.now() - this.swapsFrom < SWAP_MOST_MS) return;
    clearTimeout(this.swapTimer);
    for (const t of this.swaps.values()) this.send(t.layer, t.data);
    this.swaps.clear();
  }

  /** Whether the tile of `depth` at column `x` and row `y` lies in the last view. */
  private seen(depth: number, x: number, y: number): boolean {
    const v = this.last, s = this.squaresOf(depth);
    return v !== null && (x + 1) * s > v.x && x * s < v.x + v.w && (y + 1) * s > v.y && y * s < v.y + v.h;
  }

  /** Whether the page shows another layer than page `before` anywhere in the last view. */
  private showsOtherThan(before: Page | null): boolean {
    const v = this.last, page = this.page!;
    if (!v || !before || before.depth !== page.depth) return true;
    const [nx, ny] = this.across(page.depth), s = this.squaresOf(page.depth), clip = (c: number, n: number) => Math.min(Math.max(Math.floor(c / s), 0), n - 1);
    for (let y = clip(v.y, ny); y <= clip(v.y + v.h, ny); y++) {
      for (let x = clip(v.x, nx); x <= clip(v.x + v.w, nx); x++) if (shownAt(page, x, y) !== shownAt(before, x, y)) return true;
    }
    return false;
  }

  /** The page at the depth the view is drawn at (sent to the GPU at the next draw where it changed): for each of its
   * tiles in its window about the last view (`PAGE_AHEAD`), then for each of the coarsest, the layer of the finest kept
   * tile that holds it and of the one kept before that (its nearest kept ancestor), -1 for none. */
  private makePage(): void {
    const depth = this.depth, [d0] = this.meta.depths, [nx, ny] = this.across(depth), [cw, ch] = this.across(d0), s = this.squaresOf(depth), v = this.last;
    const range = (from: number, span: number, n: number) => (v ? [Math.max(0, Math.floor((from - PAGE_AHEAD * span) / s)), Math.min(n - 1, Math.floor((from + span * (1 + PAGE_AHEAD)) / s))] : [0, n - 1]);
    const [x0, x1] = range(v?.x ?? 0, v?.w ?? 0, nx), [y0, y1] = range(v?.y ?? 0, v?.h ?? 0, ny);
    const w = Math.max(x1 - x0 + 1, 0), h = Math.max(y1 - y0 + 1, 0), across = Math.max(w, cw, PAGE_HEAD), data = new Float32Array(4 * across * (1 + h + ch)).fill(-1);
    data.set([x0, y0, w, h, d0, cw, ch, 0]);
    // Of the tile of depth `d` at column `x` and row `y`, the layers of the finest kept tile that holds it and of the
    // kept one before that.
    const chain = (d: number, x: number, y: number, at: number) => {
      for (let shown = false; d >= d0; d--, x >>= 1, y >>= 1) {
        const k = this.kept.get(keyOf(d, x, y));
        if (!k) continue;
        data[at + +shown] = k.layer;
        if (shown) return;
        shown = true;
      }
    };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) chain(depth, x0 + x, y0 + y, 4 * ((1 + y) * across + x));
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) chain(d0, x, y, 4 * ((1 + h + y) * across + x));
    const was = this.page, page: Page = { depth, d0, window: [x0, y0, w, h], coarse: [cw, ch], across, data };
    if (was && was.depth === depth && was.across === across && was.window.every((c, k) => c === page.window[k]) && was.data.every((c, k) => c === data[k])) return;
    this.page = page;
    this.pageDue = true;
  }

  /** The textures the land program reads (land.wgsl): the tiles' three planes, the page and each layer's tile (depth,
   * column, row, when it came), sent to `gpu` as they change; and the time since the tiles started, ms. */
  textures(gpu: Gpu): { atlas: Texture; areas: Texture; others: Texture; pages: Texture; page: Page; tiles: Texture; now: number } {
    const side = this.meta.size + 2 * this.meta.gutter, n = side * side;
    this.atlas ??= gpu.texture('tiles', side, side, 'rgba16float', MOST_TILES);
    this.areas ??= gpu.texture('tiles', side, side, 'rgba16float', MOST_TILES);
    this.others ??= gpu.texture('tiles', side, side, 'rg16float', MOST_TILES);
    this.tilesTex ??= gpu.texture('tiles', MOST_TILES, 2, 'rgba32float');
    const now = performance.now() - this.start;
    if (this.held && this.pages && this.pageSent) return { atlas: this.atlas, areas: this.areas, others: this.others, pages: this.pages, page: this.pageSent, tiles: this.tilesTex, now };
    if (this.come.length) this.written++;
    for (const c of this.come) {
      gpu.write(this.atlas, c.data.subarray(0, PLANE_A * n), 0, c.layer);
      gpu.write(this.areas, c.data.subarray(PLANE_A * n, (PLANE_A + PLANE_B) * n), 0, c.layer);
      gpu.write(this.others, c.data.subarray((PLANE_A + PLANE_B) * n, (PLANE_A + PLANE_B + PLANE_C) * n), 0, c.layer);
    }
    this.come = [];
    const page = this.page!;
    if (this.pageDue) {
      const rows = 1 + page.window[3] + page.coarse[1];
      if (this.pages?.w !== page.across || this.pages.h !== rows) { if (this.pages) gpu.drop(this.pages); this.pages = gpu.texture('tiles', page.across, rows, 'rgba32float'); }
      gpu.write(this.pages, page.data);
      this.pageSent = page;
      this.pageDue = false;
      this.written++;
    }
    if (!this.fades) this.faded(now);
    if (this.numbersDue) { gpu.write(this.tilesTex, this.numbers); this.numbersDue = false; this.written++; }
    return { atlas: this.atlas, areas: this.areas, others: this.others, pages: this.pages!, page: this.pageSent!, tiles: this.tilesTex, now };
  }

  /** End at `now` (ms since the tiles started) the fade of every tile still fading in: a frame drawn with no fade shows
   * each whole, and a later frame that fades (the map drawn at the screen's pixels again) must not show the tile it
   * replaced once more. */
  private faded(now: number): void {
    for (const k of this.kept.values()) {
      if (now - k.came >= TILE_FADE_MS) continue;
      k.came = now - TILE_FADE_MS;
      this.numbers[4 * k.layer + 3] = k.came;
      this.numbersDue = true;
    }
    this.lastCame = Math.min(this.lastCame, now - TILE_FADE_MS);
  }

  stop(gpu: Gpu | null): void {
    clearTimeout(this.rebuildTimer);
    clearTimeout(this.swapTimer);
    this.workers.forEach(w => w.worker.terminate());
    URL.revokeObjectURL(this.url);
    if (gpu) for (const t of [this.atlas, this.areas, this.others, this.pages, this.tilesTex]) if (t) gpu.drop(t);
  }
}
