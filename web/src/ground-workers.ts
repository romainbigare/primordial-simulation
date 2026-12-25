// The tiles' workers (tiles-worker.ts): started from the page's script as text, each with its own copy of the core and of the
// terrain's samples, and each the leader of a pool of its own (pool.ts); what they answer is handed to the tiles.
import { roomFor } from './core-memory';
import { spend } from './cost';
import type { GroundOf } from './ground-types';
import type { TileWorker } from './ground-build';

/** Cores the page, the world's worker, a tiles' worker and the drawing keep busy. */
const SPARE_CORES = 4;
/** Memory, GB, under which a device (where the browser says how much it has) has no room for a second copy of the ground. */
const TWO_WORKERS_GB = 4;
/** The tiles' workers: two where the browser has cores to spare beside the world's worker and the page (it says how
 * many it has), memory for a second copy of the ground (where it says: `navigator.deviceMemory`, `TWO_WORKERS_GB`) and a
 * pointer that is not a finger's (a screen touched with a finger is a phone's or a tablet's, as detail.ts reads it),
 * else one. Each holds its own copy of the core and of the terrain's samples, which the wasm memory keeps at its peak. */
const WORKERS = (navigator.hardwareConcurrency ?? 1) > SPARE_CORES && ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? Infinity) >= TWO_WORKERS_GB && !matchMedia('(pointer: coarse)').matches ? 2 : 1;

/** What a worker answers (tiles-worker.ts): a tile made (`nav`: one of the walk's), or the ground made again. */
export interface Answer { id: number; kind: string; nav?: boolean; depth: number; x: number; y: number; data: Uint16Array; rock?: Uint16Array; rows: [number, number]; text: string; gen: number; squares: Uint8Array; ms: number; memory: number; threads: number }

/** What the tiles do with the answers. `rebuilt` is told the answer of the first worker alone (`first`), the one that sends back
 * the rock and the squares changed. */
export interface Answers {
  error(text: string): void;
  ready(rock: Uint16Array | undefined): void;
  tile(m: Answer): void;
  rebuilt(first: Answer | null, gen: number): void;
  course(id: number, text: string): void;
}

/** Start the workers from the script `url` on the core `wasm` and the ground `ground`, their pools' helpers from the script `helper`. */
export function startWorkers(url: string, helper: string, wasm: ArrayBuffer, ground: GroundOf, on: Answers): TileWorker[] {
  const workers: TileWorker[] = [];
  for (let k = 0; k < WORKERS; k++) {
    const w = { worker: new Worker(url), ready: false, busy: false, memory: 0, threads: 1 };
    w.worker.onerror = e => on.error(e.message || 'The worker of the ground\'s tiles failed.');
    w.worker.onmessage = e => {
      const m = e.data as Answer;
      if (m.kind === 'error') return on.error(m.text);
      if (m.kind === 'ready') { w.ready = true; return on.ready(m.rock); }
      if (m.kind === 'tile') {
        w.busy = false; w.memory = m.memory; w.threads = m.threads; spend('tile ms', m.ms);
        on.tile(m);
      }
      if (m.kind === 'course') return on.course(m.id, m.text);
      if (m.kind === 'rebuilt') on.rebuilt(k === 0 ? m : null, m.gen);
    };
    const copy = k === WORKERS - 1 ? wasm : wasm.slice(0);
    // The last worker takes ownership of the saved terrain. Earlier workers already have their copies.
    const transfer = k === WORKERS - 1 && 'parts' in ground ? [copy, ground.parts] : [copy];
    w.worker.postMessage({ cmd: 'init', wasm: copy, room: roomFor('ground'), helper, ground, answer: k === 0 }, transfer);
    workers.push(w);
  }
  return workers;
}
