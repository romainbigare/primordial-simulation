// The memory of an instance of the core (ew.wasm). The module takes a shared memory, handed in when it starts, so that
// the helpers of the world's pool (pool.ts) run on the world's. A browser makes a shared memory for any page; only a page
// that is cross-origin isolated may hand it to another worker (isolated.ts), and elsewhere it serves the one worker that
// made it. (No import here: the build and the tools of `web/look` read this file as it stands.)

/** Bytes of a page of a WebAssembly memory. */
const PAGE = 65536;
/** The memory an instance starts with, bytes: room for the module's own data and stack (wasm.mjs links it so). */
export const FIRST_BYTES = 16 * 2 ** 20;
/** The most memory the world's core and a ground's worker's grow to, bytes. An iPhone keeps the whole room from the start,
 * 2 GB for all of a page before iOS 18, so a phone asks for three times what its largest world takes (docs/costs.md);
 * elsewhere the world has all that 32 bits address. */
const ROOM = { phone: { world: 2 ** 30, ground: 2 ** 29 }, other: { world: 2 ** 32, ground: 2 ** 31 } };

/** The room for the memory of the core of `use` on this device (a pointer that is a finger's is a phone's or a tablet's). */
export const roomFor = (use: 'world' | 'ground'): number => ROOM[matchMedia('(pointer: coarse)').matches ? 'phone' : 'other'][use];

/** A shared memory that grows to `most` bytes, or to what the browser gives: where it has no such room the memory asks for
 * half as much, and again. */
function sharedMemory(most: number): WebAssembly.Memory {
  for (let room = most; ; room /= 2) {
    try {
      return new WebAssembly.Memory({ initial: FIRST_BYTES / PAGE, maximum: room / PAGE, shared: true });
    } catch (e) {
      if (room / 2 < FIRST_BYTES) throw e;
    }
  }
}

/** An instance of the core `compiled` on a memory of its own that grows to `most` bytes: its exports, that memory one of
 * them (`memory`). */
export function startCore<Core>(compiled: WebAssembly.Module, most: number): Core {
  return new WebAssembly.Instance(compiled, { env: { memory: sharedMemory(most) } }).exports as Core;
}

/** A copy of `n` bytes from `at` of the core's memory `memory`, for the page to take over (a view of shared memory can
 * neither be handed over nor read as text). */
export const copied = (memory: WebAssembly.Memory, at: number, n: number): Uint8Array<ArrayBuffer> => new Uint8Array(memory.buffer, at, n).slice();
