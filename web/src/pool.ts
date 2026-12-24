// The pool of the live world: the threads that share the loops of a month (core/src/par). The world's worker leads it, and
// each helper is a worker of its own (pool-helper.ts) that runs the same core on the same memory. The world is the same
// for any number of them, so the worker waits for none: a helper joins once it started, and where a page may share no
// memory (isolated.ts) the worker runs the world alone.
import { startCore } from './core-memory';
import type { HelperStart } from './pool-helper';

/** What the core exports for its pool (wasm/src/pool.rs, and the linker's own of a thread). */
interface PoolCore { memory: WebAssembly.Memory; pool_lead(): void; pool_room(len: number): number; __tls_size: WebAssembly.Global<'i32'> }

/** The most threads of the pool: the loops of a month are short, and a fifth thread saves less than it costs. */
const THREADS_MOST = 4;
/** Bytes of a helper's stack: as much as the linker gives the module's own. */
const STACK = 2 ** 20;

/** The threads of the pool of a device that says it has `cores`: all but one, which draws the page. (An iPhone says 4 of
 * its 6, so its ground's worker and the card's process have a core too.) */
export const poolSize = (cores: number): number => Math.min(Math.max(cores - 1, 1), THREADS_MOST);

let helpers: Worker[] = [];

/** The world's core `compiled` on a new memory of `room` bytes at most, with its helpers started from the script `helper`;
 * those of the core before it end. */
export function startPooled<Core extends object>(compiled: WebAssembly.Module, room: number, helper: string): Core {
  helpers.forEach(w => w.terminate());
  helpers = [];
  const core = startCore<Core & PoolCore>(compiled, room), size = self.crossOriginIsolated ? poolSize(navigator.hardwareConcurrency) : 1;
  if (size > 1) {
    core.pool_lead();
    const url = URL.createObjectURL(new Blob([helper], { type: 'text/javascript' }));
    for (let k = 1; k < size; k++) {
      const worker = new Worker(url), top = core.pool_room(STACK + core.__tls_size.value) + STACK;
      // (One that cannot start leaves the world to the others; one that stops in a loop stops this worker too, which says so.)
      worker.onerror = e => e.preventDefault();
      worker.postMessage({ compiled, memory: core.memory, top } satisfies HelperStart);
      helpers.push(worker);
    }
  }
  return core;
}
