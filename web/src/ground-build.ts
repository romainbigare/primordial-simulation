// The builds handed to the tiles' workers: the world's samples built anew (its relief) and the levels its ponds' liquid
// stands at, one build at a time, and the ground's version each build makes.
import type { Built } from './ground-types';
import { ROCK_PLANES } from './land-rock';

/** While the world plays, the ground's workers make the ground again at most this often, ms: a world at full speed
 * builds its samples every few seconds, each making of the ground takes a worker seconds and every kept tile is made
 * again after it, so a worker would do nothing else, on a core the world's own worker needs; ten years' load moves
 * the ground too little to see between two. */
const REBUILD_EVERY_MS = 30000;
/** A pond's level that moved by less than this since the levels last handed to the workers is not handed again, m:
 * its shore is drawn where it was (view/src/ground/shore.rs `STAND_STEP_M`). */
const STAND_STEP_M = 0.25;

/** Lay into the rock `rock`, in place, the band of rows `rows` [from, to) of samples from `band` (wasm/src/ground.rs
 * `rock_rows`: of each of the four planes those rows in turn). */
export function layRows(rock: Uint16Array, band: Uint16Array, [from, to]: [number, number]): void {
  if (to <= from) return;
  const plane = rock.length / ROCK_PLANES, rows = band.length / ROCK_PLANES;
  for (let p = 0; p < ROCK_PLANES; p++) rock.set(band.subarray(p * rows, (p + 1) * rows), p * plane + (rows / (to - from)) * from);
}

/** A worker making tiles: whether it has been asked for a tile it has not answered, and the memory it said it holds. */
export interface TileWorker { worker: Worker; ready: boolean; busy: boolean; memory: number; threads: number }

export class TileBuilds {
  /** The ground's version: how many times the world's samples were built anew and handed to the workers (`rebuild`); a
   * tile made of an older one is stale. The last version whose changed tiles the first worker told (`told`): till it
   * is the latest, a tile kept may be stale and not yet known to be. */
  gen = 0;
  told = 0;
  /** The version of the samples of each ground version handed to the workers (`gen`). */
  readonly versionOf = new Map<number, number>();
  /** The relief of the latest build not yet handed to the workers (`rebuild`). */
  waiting: Built | null = null;
  /** The workers still making the ground of the last build handed to them: the next waits till none is
   * (`more`), so a worker never makes a build a newer one would make whole again; and whether that one is to be
   * handed at once. */
  private building = 0;
  private urgent = false;
  /** When the last build was handed, ms, and the timer of the next. */
  private rebuiltAt = -Infinity;
  private rebuildTimer = 0;
  /** The last complete frame's secondary links and whether the workers still need them. */
  private links: Uint8Array = new Uint8Array();
  private forksWaiting = false;
  private forksHanded: Uint8Array = new Uint8Array();
  /** The pond levels waiting and those handed last, m (NaN where dry). */
  private levelsWaiting: Float64Array | null = null;
  private levelsHanded: Float64Array | null = null;

  /** `previewed`: the version the preview of edits is drawn over, which a ground version not handed has. */
  constructor(private workers: TileWorker[], version: number, private previewed: () => number) {
    this.versionOf.set(0, version);
  }

  /** The version of the samples of ground version `gen`. */
  versionAt(gen: number): number { return this.versionOf.get(gen) ?? this.previewed(); }

  /** The world built its samples anew from `relief` (wasm/src/world.rs `relief`; null: no new build): each worker makes
   * its ground again (`ground_built`), with its shore at the levels its ponds' liquid stands at where they moved
   * (`stand`, `ground_stood`), and the tiles asked after are of it. While the world plays (`now` false) at most once
   * every `REBUILD_EVERY_MS`, of the latest build come; a held world's ground at once. */
  rebuild(relief: Built | null, now: boolean): void {
    this.waiting = relief ?? this.waiting;
    this.urgent = now;
    clearTimeout(this.rebuildTimer);
    if ((!this.waiting && !this.levelsWaiting && !this.forksWaiting) || this.building > 0) return;
    const wait = now ? 0 : this.rebuiltAt + REBUILD_EVERY_MS - performance.now();
    if (wait > 0) { this.rebuildTimer = window.setTimeout(() => this.rebuild(null, true), wait); return; }
    const built = this.waiting, levels = this.levelsWaiting;
    // Rebuilding the samples clears every connector. Reinstall even unchanged links on the new graph.
    const links = this.forksWaiting || (built && this.links.length) ? this.links : null;
    if (links) this.forksHanded = links;
    this.forksWaiting = false;
    const version = built ? built.version : this.versionAt(this.gen);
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
      const forks = links?.slice().buffer ?? null;
      const stood = levels ? (last ? levels : levels.slice()).buffer : null;
      // (Only the first sends back the rock and the squares changed.)
      w.worker.postMessage({ cmd: 'built', relief, forks, levels: stood, gen: this.gen, answer: k === 0 }, [relief, stood, forks].filter((b): b is ArrayBuffer => b !== null));
    });
  }

  /** The levels of the world's ponds' liquid, m, one a pond of its samples (NaN: one holds none; land.ts `set`, the
   * table's): handed to the workers with the next build where one moved by more than `STAND_STEP_M` since those handed
   * last, or came to hold liquid or holds none any more. */
  stand(levels: Float32Array): void {
    const was = this.levelsHanded;
    const moved = !was || was.length !== levels.length || levels.some((l, p) => Number.isNaN(l) !== Number.isNaN(was[p]) || Math.abs(l - was[p]) > STAND_STEP_M);
    if (!moved) return;
    this.levelsWaiting = Float64Array.from(levels);
  }

  /** Compare with what the workers have, including a return to the old geometry while a build waits. */
  forks(bytes: Uint8Array): void {
    const was = this.forksHanded;
    const changed = bytes.length !== was.length || bytes.some((b, i) => b !== was[i]);
    this.forksWaiting = changed;
    this.links = bytes;
  }

  /** A worker made the ground again. */
  made(): void { this.building--; }

  /** Once all did, the build or the levels waiting are handed. */
  more(): void {
    if (this.building === 0 && (this.waiting || this.levelsWaiting || this.forksWaiting)) this.rebuild(null, this.urgent);
  }

  /** Stop the timer of the next build. */
  stop(): void { clearTimeout(this.rebuildTimer); }
}
