// A helper of the world's pool (pool.ts): a worker that runs the loops the world's worker opens (`pool_help`, core/src/par),
// on an instance of the core of its own over the world's memory. It runs as a separate script, built into the page as text
// (build.mjs), and never returns to its messages: the world's worker ends it.

/** What a helper starts with: the core compiled, the world's memory, and the top of the stack kept for it there, over
 * which its thread-locals lie. */
export interface HelperStart { compiled: WebAssembly.Module; memory: WebAssembly.Memory; top: number }

/** What the core exports for a helper (wasm/src/pool.rs, and the linker's own of a thread). */
interface HelperCore { pool_help(): void; pool_broke(): void; __stack_pointer: WebAssembly.Global<'i32'>; __wasm_init_tls(at: number): void }

self.onmessage = (e: MessageEvent<HelperStart>) => {
  const { compiled, memory, top } = e.data;
  const core = new WebAssembly.Instance(compiled, { env: { memory } }).exports as unknown as HelperCore;
  core.__stack_pointer.value = top;
  core.__wasm_init_tls(top);
  try {
    core.pool_help();
  } catch (err) {
    // (A trap unwinds nothing: the world's worker must be told, or it waits for this helper for ever.)
    core.pool_broke();
    throw err;
  }
};
