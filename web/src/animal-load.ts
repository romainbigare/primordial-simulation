// The packs of the animals' cells on their way to the card (animal-store.ts asks for them): a pack's file (`animals/<name>-<pack>-<size>.png`, web/textures/bake/animals.cjs) is fetched,
// its cells' table and three mip levels of each cell are made by the detail's worker (detail-worker.ts), the pack is given room in the array (animal-array.ts), and its cells are written to
// the card a few at a time (`TEXELS_A_FRAME`) so no frame stops for a pack.
import type { Gpu } from './gpu';
import { PackName, SIZES, Baked } from './animal-plan';
import { Cell, Head, SPRITE_GAP, SPRITE_LEVELS, SpriteArray, packKey } from './animal-array';
import { schedule } from './schedule';
import { trace } from './trace';

/** Packs fetched and decoded at once. */
const LOADS_AT_ONCE = 2;
/** The texels of cells written to the card a frame at most (each frame sends 1 MB at the most), so no frame stops for a pack. */
const TEXELS_A_FRAME = 1 << 18;
/** A size whose pack found no room is not asked for again for this long, ms. */
const RETRY_MS = 5000;

/** A pack on its way: its job's number, what it is, what the worker made of it so far and how many cells are written. */
export interface Load { job: number; key: string; ent: number; pack: PackName; size: number; head: Head | null; made: { i: number; levels: Uint8Array[] }[]; written: number; began: number }

/** What the loads ask of the store: the card they write to (none: not known yet), the packs that may not leave the array, and what to do with a pack that is whole. */
export interface LoadHost { gpu(): Gpu | null; keeps(key: string): boolean; arrived(load: Load): void }

/** What a pack's worker sends: its cells' table, then each cell's levels. */
interface Heard { job: number; frame?: number; cells?: Cell[]; cell?: number; levels?: Uint8Array[]; error?: string }

export class PackLoads {
  private readonly coming = new Map<number, Load>();
  private worker: Worker | null = null;
  private jobs = 0;
  private writing = 0;
  /** The sizes that found no room, till when; the packs that failed to load (not asked for again). */
  private readonly capped = new Map<number, { size: number; until: number }>();
  private readonly failed = new Set<string>();

  constructor(private readonly animals: Baked[], private readonly array: SpriteArray, private readonly host: LoadHost) {}

  /** Whether packs are on their way. */
  get busy(): boolean { return this.coming.size > 0; }

  /** Whether another pack may start, and none of animal `ent`'s pack `pack` is on its way. */
  free(ent: number, pack: PackName): boolean {
    return this.coming.size < LOADS_AT_ONCE && ![...this.coming.values()].some(l => l.ent === ent && l.pack === pack);
  }

  /** Whether the pack `key` failed to load. */
  broken(key: string): boolean { return this.failed.has(key); }

  /** The largest size (an index of `SIZES`) animal `ent` may be asked for at `now` ms, or `most` where none found no room lately. */
  cap(ent: number, now: number, most: number): number {
    const c = this.capped.get(ent);
    return c && c.until > now ? c.size : most;
  }

  /** Whether pack `key` is on its way. */
  loading(key: string): boolean { return [...this.coming.values()].some(l => l.key === key); }

  /** Start the pack of animal `ent` at `size`: fetch it and hand it to the worker. */
  begin(ent: number, pack: PackName, size: number): void {
    const job = ++this.jobs, load: Load = { job, key: packKey(ent, pack, size), ent, pack, size, head: null, made: [], written: 0, began: performance.now() };
    this.coming.set(job, load);
    const file = `animals/${this.animals[ent].name}-${pack}-${SIZES[size]}.png`;
    fetch(file).then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${file}: ${r.status}`)))).then(bytes => {
      if (this.coming.get(job) !== load) return;
      this.workerOf().postMessage({ pack: bytes, levels: SPRITE_LEVELS, job }, [bytes]);
    }).catch(e => this.giveUp(load, String(e instanceof Error ? e.message : e), true));
  }

  private workerOf(): Worker {
    if (!this.worker) {
      const source = document.getElementById('detail-src')?.textContent ?? '';
      const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
      this.worker = new Worker(url);
      URL.revokeObjectURL(url);
      this.worker.onmessage = e => this.heard(e.data);
    }
    return this.worker;
  }

  /** All loads stop, and the failures are forgotten where `forgetFailed` (the card was lost: every pack is loaded anew). */
  stop(forgetFailed: boolean): void {
    this.coming.clear();
    this.worker?.terminate();
    this.worker = null;
    if (forgetFailed) this.failed.clear();
  }

  /** The worker said something of a pack. */
  private heard(m: Heard): void {
    const load = this.coming.get(m.job);
    if (!load) return;
    if (m.error) return this.giveUp(load, m.error, true);
    if (m.cells) return this.roomFor(load, { frame: m.frame!, cells: m.cells });
    if (m.levels) { load.made.push({ i: m.cell!, levels: m.levels }); this.writeSoon(); }
  }

  /** The pack's cells are known: find them room (the least used packs that are not kept leave if it takes it; the last base pack of a kind never). */
  private roomFor(load: Load, head: Head): void {
    const sizes = head.cells.map((c): [number, number] => [c.w + SPRITE_GAP, c.h + SPRITE_GAP]);
    if (this.array.place(this.host.gpu()!, load.key, load.ent, load.pack, sizes, k => this.host.keeps(k) || this.loading(k))) load.head = head;
    else this.giveUp(load, 'no roomFor', false);
  }

  /** A pack is given up: its room is given back; where `broken`, it is not asked for again, else its size is not asked for for a while. */
  private giveUp(load: Load, why: string, broken: boolean): void {
    if (!this.coming.delete(load.job)) return;
    this.array.unplace(load.key);
    if (broken) this.failed.add(load.key); else this.capped.set(load.ent, { size: load.size - 1, until: performance.now() + RETRY_MS });
    trace('animals-packsFailed', { key: load.key, why });
  }

  /** Write the cells that came, at the next frame. */
  private writeSoon(): void {
    if (!this.writing) this.writing = schedule.next(() => { this.writing = 0; this.write(); });
  }

  /** Write the cells that came to the card, `TEXELS_A_FRAME` texels at the most: each level of a cell is a box of its place. */
  private write(): void {
    const gpu = this.host.gpu(), texture = this.array.texture;
    if (!gpu || !texture) return;
    let budget = TEXELS_A_FRAME;
    for (const load of [...this.coming.values()]) {
      const laid = this.array.placesOf(load.key);
      while (load.head && laid && load.made.length && budget > 0) {
        const { i, levels } = load.made.shift()!, c = load.head.cells[i], p = laid[i];
        levels.forEach((d, k) => gpu.writeBox(texture, d, [(p.x + SPRITE_GAP / 2) >> k, (p.y + SPRITE_GAP / 2) >> k, c.w >> k, c.h >> k], k, p.layer));
        budget -= c.w * c.h;
        if (++load.written === load.head.cells.length) { this.coming.delete(load.job); this.host.arrived(load); }
      }
    }
    if ([...this.coming.values()].some(l => l.made.length)) this.writeSoon();
  }
}
