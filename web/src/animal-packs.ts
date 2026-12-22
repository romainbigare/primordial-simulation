// The animals' packs on their way to the card and on it (animal-store.ts chooses which): a pack's file (`animals/<name>-<pack>-<size>.png`) is fetched, the detail's worker (detail-worker.ts)
// makes its cells' table and mip levels, and its cells are shelved (animal-shelves.ts) in one array of a fixed size for the device, made and written in the map's batches (`Packs.upload`), with the lookup texture
// (animal-lookup.ts) that tells the shaders where each cell lies. Each animal is drawn from the smallest pack it has that is large enough.
import { Gpu, TOUCH_SCREEN, Texture } from './gpu';
import { Book, Place, Size } from './animal-shelves';
import { Lookup } from './animal-lookup';
import { Baked, PackName, SIZES, cellsOfPack, sizeDrawn } from './animal-plan';
import { trace } from './trace';

/** The side of a layer of the array, texels, the layers and the mip levels each cell keeps: a screen touched with a finger (little memory) has 19 layers of 512 with 2 levels
 * (23.75 MiB), any other 18 of 1024 with 3 (94.5 MiB). */
export const SPRITE_SIDE = TOUCH_SCREEN ? 512 : 1024, SPRITE_LAYERS = TOUCH_SCREEN ? 19 : 18, SPRITE_LEVELS = TOUCH_SCREEN ? 2 : 3;
/** The clear texels about a cell, in all: one texel of the lowest level on each side, so no read at any level reaches another cell. */
export const SPRITE_GAP = 2 ** SPRITE_LEVELS;

/** A cell of a pack: its box in its animal's frame (`lox`, `loy`) and its size. A pack's head: its frame's side and its cells in the pack's order. A pack in the array: its animal, pack and size (an index of `SIZES`). */
interface Cell { x: number; y: number; w: number; h: number; lox: number; loy: number }
interface Head { frame: number; cells: Cell[] }
interface Resident extends Head { ent: number; pack: PackName; size: number }

/** Packs fetched and decoded at once, and how long a size whose pack found no room waits, ms. */
const LOADS_AT_ONCE = 2, RETRY_MS = 5000;
/** The bytes of the array (four a texel, every layer and level) and of the blank (two layers of one texel): what making them is counted as in a batch. */
const ARRAY_BYTES = SPRITE_LAYERS * 4 * Array.from({ length: SPRITE_LEVELS }, (_, k) => (SPRITE_SIDE >> k) ** 2).reduce((a, b) => a + b, 0), BLANK_BYTES = 2 * 4;

/** A pack on its way: its job, what it is, what the worker made of it so far and how many cells are written. */
interface Load { job: number; key: string; ent: number; pack: PackName; size: number; head: Head | null; made: { i: number; levels: Uint8Array[] }[]; written: number; began: number }

export const packKey = (ent: number, pack: PackName, size: number): string => `${ent}/${pack}/${size}`;
const drawnKey = (ent: number, pack: PackName): string => `${ent}/${pack}`;

/** The packs of one card and the size each animal is drawn from. `need(ent)`: the size (an index of `SIZES`) `ent` needs now; `floor(ent)`: whether its smallest size stays. */
export class Packs {
  /** The card the array is on, and the array (none: no pack has found room yet). */
  gpu: Gpu | null = null;
  texture: Texture | null = null;
  private blank: Texture | null = null;
  private book: Book | null = null;
  private lookup: Lookup | null = null;
  private readonly residents = new Map<string, Resident>();
  private readonly drawn = new Map<string, number>();
  private clock = 0;
  /** The packs on their way, the sizes that found no room (till when, ms) and the packs that failed (not asked for again). */
  readonly coming = new Map<number, Load>();
  readonly capped = new Map<number, { size: number; until: number }>();
  readonly failed = new Set<string>();
  private worker: Worker | null = null;
  private jobs = 0;

  /** `wake`: asked to draw again once a pack came into use. */
  constructor(private readonly animals: Baked[], private readonly need: (ent: number) => number, private readonly floor: (ent: number) => boolean, private readonly wake: () => void) {}

  /** Whether anything is in the array or on its way to it. */
  get held(): boolean { return this.texture !== null || this.residents.size > 0 || this.coming.size > 0; }

  /** The array on `gpu`, else a blank texel (no animal is drawn); none before the job made one (`upload`). */
  on(gpu: Gpu): Texture | null { return this.gpu === gpu && this.texture ? this.texture : this.blank; }

  /** The lookup of the cells on `gpu` (none before it is made). */
  cells(gpu: Gpu): Texture | null { return this.lookupOf().on(gpu); }

  /** Whether the card is to be sent something: a texture to make (the blank, the lookup, the array once a pack has room in it), cells of a pack to write, or the lookup's cells. */
  due(): boolean {
    const gpu = this.gpu;
    if (!gpu) return false;
    return this.toMake(gpu) || this.lookupOf().due(gpu) || this.cellsWait();
  }

  /** Whether a texture is not made yet on `gpu`. The array waits for a pack that has room in it. */
  private toMake(gpu: Gpu): boolean { return !this.blank || this.lookupOf().on(gpu) === null || (!this.texture && [...this.coming.values()].some(l => l.head !== null)); }

  /** Whether cells of a pack that has room wait to be written. */
  private cellsWait(): boolean { return this.texture !== null && [...this.coming.values()].some(l => l.head && l.made.length); }

  /** One piece of the upload, on `gpu`: the textures not made are made (and read while empty, `HeldGpu.touch`: the cells go in a later piece); else the cells that came are written up to `limit` bytes (one
   * cell at least) and the lookup's cells sent. The bytes. */
  upload(gpu: Gpu, limit: number): number {
    let bytes = 0;
    if (!this.blank) { this.blank = gpu.texture('animals', 1, 1, 'rgba8unorm-srgb', 2, 1); bytes += BLANK_BYTES; }
    bytes += this.lookupOf().make(gpu);
    if (!this.texture && [...this.coming.values()].some(l => l.head !== null)) { this.texture = gpu.texture('animals', SPRITE_SIDE, SPRITE_SIDE, 'rgba8unorm-srgb', SPRITE_LAYERS, SPRITE_LEVELS); bytes += ARRAY_BYTES; }
    return bytes > 0 ? bytes : this.write(gpu, limit) + this.lookupOf().send(gpu);
  }
  private lookupOf(): Lookup { return (this.lookup ??= new Lookup(this.animals.reduce((n, e) => n + e.cells, 0))); }

  /** Whether the pack is in the array at `size` or larger. */
  has(ent: number, pack: PackName, size: number): boolean { return SIZES.some((_, s) => s >= size && this.residents.has(packKey(ent, pack, s))); }

  /** Where the cells of pack `key` lie (none: it has no room). */
  private placesOf(key: string): Place[] | undefined { return this.book?.packs.get(key)?.places; }

  /** Point the lookup's cells of the pack at its resident `r` (none: at none). */
  private pointCells(ent: number, pack: PackName, r: Resident | null): void {
    const at = r ? this.placesOf(packKey(ent, pack, r.size))! : [];
    cellsOfPack(this.animals[ent], pack).forEach((cell, j) => {
      const c = r?.cells[j], p = at[j];
      this.lookupOf().set(this.animals[ent].first + cell, c ? { layer: p.layer, x: p.x + SPRITE_GAP / 2, y: p.y + SPRITE_GAP / 2, frame: r!.frame, lox: c.lox, loy: c.loy, w: c.w, h: c.h } : null);
    });
  }

  /** Draw the pack from the size `sizeDrawn` picks for `need`; whether that changed what is drawn. */
  private drawFrom(ent: number, pack: PackName, need: number): boolean {
    const have = SIZES.map((_, s) => s).filter(s => this.residents.has(packKey(ent, pack, s)));
    const size = sizeDrawn(have, need), was = this.drawn.get(drawnKey(ent, pack));
    if (size === was) return false;
    this.pointCells(ent, pack, size === undefined ? null : this.residents.get(packKey(ent, pack, size))!);
    if (size === undefined) this.drawn.delete(drawnKey(ent, pack)); else this.drawn.set(drawnKey(ent, pack), size);
    return true;
  }

  /** Draw the pack from the size `need` asks for and mark the pack drawn from as used now (the least used leave first); whether that changed what is drawn. */
  use(ent: number, pack: PackName, need: number): boolean {
    const changed = this.drawFrom(ent, pack, need), size = this.drawn.get(drawnKey(ent, pack));
    if (size !== undefined) this.book?.touch(packKey(ent, pack, size), ++this.clock);
    return changed;
  }

  /** Packs `keys` leave: all first, then each animal that lost one is drawn from what stays (none is pointed at a pack that is leaving). */
  private left(keys: string[]): void {
    const gone = keys.flatMap(key => this.residents.get(key) ?? []);
    for (const r of gone) { const key = packKey(r.ent, r.pack, r.size); this.residents.delete(key); this.book!.remove(key); }
    for (const r of gone) this.drawFrom(r.ent, r.pack, this.need(r.ent));
  }

  /** Find pack `key` room for cells of `sizes`: the least used packs leave if it takes it, but not the smallest of the kinds that stay (`floor`), those on their way and the last base pack
   * of a kind. Whether it found room (the array is made with the first). */
  private place(key: string, ent: number, pack: PackName, sizes: Size[]): boolean {
    const loading = (k: string) => [...this.coming.values()].some(l => l.key === k);
    const stays = (k: string) => { const r = this.residents.get(k); return (r !== undefined && r.pack === 'base' && r.size === 0 && this.floor(r.ent)) || loading(k); };
    const got = (this.book ??= new Book(SPRITE_LAYERS, SPRITE_SIDE)).add(key, pack === 'base' ? `${ent}` : null, sizes, ++this.clock, stays);
    this.left(got.evicted);
    if (!got.places) return false;
    return true;
  }

  /** The pack is whole in the array: the animal is drawn from it where it is the size it needs, and the sizes below it that nothing holds leave. */
  private whole(ent: number, pack: PackName, size: number, head: Head): void {
    this.residents.set(packKey(ent, pack, size), { ent, pack, size, ...head });
    this.drawFrom(ent, pack, this.need(ent));
    const now = this.drawn.get(drawnKey(ent, pack));
    this.left(Array.from({ length: size }, (_, s) => s).filter(s => !(pack === 'base' && s === 0 && this.floor(ent)) && s !== now).map(s => packKey(ent, pack, s)));
  }

  /** Everything is let go: loads stop, the array is dropped from the card unless it is `lost` (then the failures are forgotten and every pack is loaded anew). */
  release(lost: boolean): void {
    this.coming.clear();
    this.worker?.terminate();
    this.worker = null;
    if (lost) this.failed.clear();
    if (this.texture && !lost) this.gpu?.drop(this.texture);
    this.texture = null; this.book = null; this.lookup = null;
    if (lost) this.blank = null;
    this.residents.clear(); this.drawn.clear();
  }

  /** Whether another pack may start and none of this animal's pack is on its way. */
  free(ent: number, pack: PackName): boolean {
    return this.coming.size < LOADS_AT_ONCE && ![...this.coming.values()].some(l => l.ent === ent && l.pack === pack);
  }

  /** Fetch the pack and hand it to the worker. */
  begin(ent: number, pack: PackName, size: number): void {
    const job = ++this.jobs, load: Load = { job, key: packKey(ent, pack, size), ent, pack, size, head: null, made: [], written: 0, began: performance.now() };
    this.coming.set(job, load);
    const file = `animals/${this.animals[ent].name}-${pack}-${SIZES[size]}.png`;
    fetch(file).then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${file}: ${r.status}`)))).then(bytes => {
      if (this.coming.get(job) !== load) return;
      if (!this.worker) {
        const url = URL.createObjectURL(new Blob([document.getElementById('detail-src')?.textContent ?? ''], { type: 'text/javascript' }));
        this.worker = new Worker(url);
        URL.revokeObjectURL(url);
        this.worker.onmessage = e => this.heard(e.data);
      }
      this.worker.postMessage({ pack: bytes, levels: SPRITE_LEVELS, job }, [bytes]);
    }).catch(e => this.giveUp(load, String(e instanceof Error ? e.message : e), true));
  }

  /** The worker sent a pack's error, its cells' table (find them room) or a cell's mip levels. */
  private heard(m: { job: number; frame?: number; cells?: Cell[]; cell?: number; levels?: Uint8Array[]; error?: string }): void {
    const load = this.coming.get(m.job);
    if (!load) return;
    if (m.error) return this.giveUp(load, m.error, true);
    if (m.cells) {
      const sizes = m.cells.map((c): [number, number] => [c.w + SPRITE_GAP, c.h + SPRITE_GAP]);
      if (this.place(load.key, load.ent, load.pack, sizes)) load.head = { frame: m.frame!, cells: m.cells };
      else this.giveUp(load, 'no roomFor', false);
    } else if (m.levels) {
      load.made.push({ i: m.cell!, levels: m.levels });
      this.wake();
    }
  }

  /** A pack is given up: where `broken` it is not asked for again, else its size waits `RETRY_MS`. */
  private giveUp(load: Load, why: string, broken: boolean): void {
    if (!this.coming.delete(load.job)) return;
    this.book?.remove(load.key);
    if (broken) this.failed.add(load.key); else this.capped.set(load.ent, { size: load.size - 1, until: performance.now() + RETRY_MS });
    trace('animals-packsFailed', { key: load.key, why });
  }

  /** Write the cells that came to the array, up to `limit` bytes (one cell at least); the pack whose cells are all written is whole. The bytes written. */
  private write(gpu: Gpu, limit: number): number {
    const texture = this.texture;
    if (!texture) return 0;
    let bytes = 0;
    for (const load of [...this.coming.values()]) {
      const laid = this.placesOf(load.key);
      while (load.head && laid && load.made.length && (bytes === 0 || bytes < limit)) {
        const { i, levels } = load.made.shift()!, c = load.head.cells[i], p = laid[i];
        levels.forEach((d, k) => { gpu.writeBox(texture, d, [(p.x + SPRITE_GAP / 2) >> k, (p.y + SPRITE_GAP / 2) >> k, c.w >> k, c.h >> k], k, p.layer); bytes += d.byteLength; });
        if (++load.written === load.head.cells.length) {
          this.coming.delete(load.job);
          this.whole(load.ent, load.pack, load.size, load.head);
          trace('animals-packWhole', { key: load.key, ms: Math.round(performance.now() - load.began) });
          this.wake();
        }
      }
    }
    return bytes;
  }
}
