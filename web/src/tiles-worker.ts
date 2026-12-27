// The ground's tiles: a second Web Worker with its own instance of the core's WebAssembly (wasm/src/ground.rs `ground`,
// `tile`, `rock`), which needs no world, so the world steps in its own worker while tiles are made. The ground is that of a
// new island (`ground`, from its seed), or of the parts of a saved world's ground handed in (`ground_of_parts`), made again on the samples the
// world builds from the relief the page hands in (`ground_built`), its shore drawn at the levels its ponds' liquid
// stands at (`ground_stood`). The worker leads a pool of helpers on its memory, as the world's worker does (pool.ts), which
// share the loops of a tile. One worker (`answer` at `init`) sends the rock: whole
// once ready, and after each build the band of rows of it the build may have changed (`rock_rows`). It runs as a separate
// script, built into the page as text (build.mjs), started from a Blob by ground.ts, and makes one tile at a time, as
// the page asks, in the order it asks.
import { copied } from './core-memory';
import { startPooled } from './pool';
import { SHAPE_CODE } from './shape';
import type { GroundOf } from './ground';

interface Core {
  memory: WebAssembly.Memory;
  ground(seed: number, size: number, south: number, north: number, shape: number, coarseGround: number): number;
  input(len: number): number;
  ground_of_parts(): number;
  tile(depth: number, x: number, y: number): number;
  rock(): number;
  rock_rows(): number;
  ground_built(): number;
  ground_stood(): number;
  ground_linked(): number;
  /** The threads that share a tile's loops now (wasm/src/pool.rs). */
  pool_threads(): number;
  ground_course(x: number, y: number): number;
  out_len(): number;
}
type Command =
  | { cmd: 'init'; wasm: ArrayBuffer; room: number; helper: string; ground: GroundOf; answer: boolean }
  | { cmd: 'course'; id: number; at: [number, number] }
  | { cmd: 'tile'; nav?: boolean; depth: number; x: number; y: number; gen: number }
  | { cmd: 'built'; forks: ArrayBuffer | null; relief: ArrayBuffer | null; levels: ArrayBuffer | null; gen: number; answer: boolean };

/** The numbers before the rock's rows (wasm/src/ground.rs `rock_rows`): the band of rows, u32. */
const ROWS_HEAD = 2;

const host = self as unknown as { postMessage(m: unknown, transfer: Transferable[]): void; onmessage: ((e: MessageEvent<Command>) => void) | null };
let core: Core | null = null;
/** Why the core stopped, in plain words, once a call trapped inside it (a panic aborts and leaves its state locked):
 * every command after is answered with it. */
let stopped = '';

/** The messages, each handled once the one before is done: a tile or a build asked while the core is still starting
 * waits for it. (The page hands a build only once every worker made the last, ground.ts `rebuild`.) */
let handled: Promise<void> = Promise.resolve();
host.onmessage = e => {
  handled = handled.then(() => handle(e.data));
};

async function handle(m: Command): Promise<void> {
  if (stopped) return host.postMessage({ kind: 'error', text: stopped }, []);
  try {
    if (m.cmd === 'init') {
      core = startPooled<Core>(await WebAssembly.compile(m.wasm), m.room, m.helper);
      const g = m.ground;
      // The parts of a saved world's ground handed in (`input`), or the seed's: the core answers nothing, or why it refused it.
      let at: number;
      if ('parts' in g) {
        const n = g.parts.byteLength;
        const into = core.input(n); // (it may grow the memory: its buffer is read after)
        new Uint8Array(core.memory.buffer, into, n).set(new Uint8Array(g.parts));
        at = core.ground_of_parts();
      } else at = core.ground(g.seed, g.size, g.band[0], g.band[1], SHAPE_CODE[g.shape], Number(g.coarseGround));
      const refused = new TextDecoder().decode(copied(core.memory, at, core.out_len()));
      if (refused) throw new Error(refused);
      // The rock of each of the terrain's samples, with the word that the worker is ready (of the worker that answers;
      // the others say they are ready).
      if (!m.answer) { host.postMessage({ kind: 'ready' }, []); return; }
      const r = core.rock();
      const rock = new Uint16Array(copied(core.memory, r, core.out_len()).buffer);
      host.postMessage({ kind: 'ready', rock }, [rock.buffer]);
    } else if (m.cmd === 'course' && core) {
      const at = core.ground_course(...m.at);
      const text = new TextDecoder().decode(copied(core.memory, at, core.out_len()));
      host.postMessage({ kind: 'course', id: m.id, text }, []);
    } else if (m.cmd === 'tile' && core) {
      const t0 = performance.now(), at = core.tile(m.depth, m.x, m.y);
      if (core.out_len() === 0) throw new Error(`The ground has no tiles of depth ${m.depth}.`);
      const data = new Uint16Array(copied(core.memory, at, core.out_len()).buffer);
      // With the time it took, ms, the bytes of the core's memory and the threads of its pool, for the page's cost line and log.
      host.postMessage({ kind: 'tile', nav: m.nav, depth: m.depth, x: m.x, y: m.y, data, gen: m.gen, ms: performance.now() - t0, memory: core.memory.buffer.byteLength, threads: core.pool_threads() }, [data.buffer]);
    } else if (m.cmd === 'built' && core) {
      // The ground made again on the samples the world built (`ground_built`), where a relief came, then its shore
      // drawn at its ponds' levels (`ground_stood`), where they came: a byte a square, 1 where its tiles changed, or why
      // the relief was refused; then the rows of the rock the build may have changed, `rows` the band of rows of
      // samples [from, to) and `rock` those rows of each of its four planes in turn (of the worker that answers; the
      // others say they are done).
      const c = core;
      const call = (bytes: ArrayBuffer, f: () => number) => {
        const n = bytes.byteLength, into = c.input(n);
        new Uint8Array(c.memory.buffer, into, n).set(new Uint8Array(bytes));
        const at = f();
        return copied(c.memory, at, c.out_len());
      };
      const built = m.relief ? call(m.relief, () => c.ground_built()) : null;
      if (built?.some(v => v > 1)) throw new Error(new TextDecoder().decode(built));
      const stood = m.levels ? call(m.levels, () => c.ground_stood()) : null;
      const linked = m.forks ? call(m.forks, () => c.ground_linked()) : null;
      if (linked?.some(v => v > 1)) throw new Error(new TextDecoder().decode(linked));
      const out = built ?? stood ?? linked ?? new Uint8Array(0);
      for (const changes of [stood, linked]) {
        if (changes && changes !== out) out.forEach((v, i) => { out[i] = v | changes[i]; });
      }
      if (!m.answer) { host.postMessage({ kind: 'rebuilt', gen: m.gen }, []); return; }
      let rows: [number, number] = [0, 0], rock = new Uint16Array(0);
      if (built) {
        const r = c.rock_rows(), band = new Uint32Array(c.memory.buffer, r, ROWS_HEAD);
        rows = [band[0], band[1]];
        rock = new Uint16Array(copied(c.memory, r + 4 * ROWS_HEAD, c.out_len() - 4 * ROWS_HEAD).buffer);
      }
      host.postMessage({ kind: 'rebuilt', gen: m.gen, squares: out, rock, rows }, [out.buffer, rock.buffer]);
    }
  } catch (err) {
    if (err instanceof WebAssembly.RuntimeError) {
      core = null;
      stopped = `The ground's tiles stopped: the core failed inside (${err.message}). Make a new world, or open a saved one.`;
    }
    host.postMessage({ kind: 'error', text: stopped || (err instanceof Error ? err.message : String(err)) }, []);
  }
}

export {};
