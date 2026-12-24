// The core as WebAssembly (`npm run wasm`): dist/ew.wasm, one module for the world's worker, its pool's helpers and the
// ground's workers. Its memory is shared and handed in (web/src/core-memory.ts), so several workers may run on one memory,
// each with a stack and thread-locals of its own. The compiler's own `std` for WebAssembly is built without atomic
// instructions, so it is built again here from the compiler's own sources (the component rust-src). That takes a flag the
// compiler keeps for its nightly builds; `RUSTC_BOOTSTRAP` gives it to the same release that builds everything else, so
// the page's core and `ew` come from one compiler.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { FIRST_BYTES } from './src/core-memory.ts';

const TARGET = 'wasm32-unknown-unknown';
/** The most memory a page may hand the core, bytes: all that 32 bits address. A worker hands less (`roomFor`). */
const MOST = 65536 * 65536;
const link = ['--shared-memory', '--import-memory', '--export-memory=memory', `--initial-memory=${FIRST_BYTES}`, `--max-memory=${MOST}`,
  // What a helper sets before it runs: its stack, and its thread-locals (`__wasm_init_tls`), of this size.
  ...['__stack_pointer', '__wasm_init_tls', '__tls_size'].map(name => `--export=${name}`)];
const flags = ['-Ctarget-feature=+atomics,+bulk-memory,+mutable-globals', ...link.map(arg => `-Clink-arg=${arg}`)];
execFileSync('cargo', ['build', '-p', 'ew-wasm', '--profile', 'wasm', '--target', TARGET, '-Zbuild-std=std,panic_abort'], {
  stdio: 'inherit',
  env: { ...process.env, RUSTC_BOOTSTRAP: '1', CARGO_ENCODED_RUSTFLAGS: flags.join('\x1f') },
});
mkdirSync('dist', { recursive: true });
copyFileSync(join(process.env.CARGO_TARGET_DIR ?? '../target', TARGET, 'wasm/ew_wasm.wasm'), 'dist/ew.wasm');
