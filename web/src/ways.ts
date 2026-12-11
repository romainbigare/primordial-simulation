// The ways of the takers of the last years (wasm/src/frames.rs `ways`, view/src/ways.rs): the moves of the herds between cells,
// kept by the shell and posted when their list changed. The line builders read them.
import { WAY, WAY_WORDS } from './layout';

/** A way: the cell the herds left, the cell they joined, the starting kind of the takers that walked, and the members a year
 * (a power of 2). */
export interface Way { from: number; to: number; root: number; perYear: number }

/** No ways (one array, so a reader of the list tells that it did not change). */
export const NO_WAYS: Way[] = [];

/** The ways of the list `bytes` (little-endian words, a record each, by the words of `WAY`), in the order the list has them. */
export function readWays(bytes: Uint8Array): Way[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength - (bytes.byteLength % (4 * WAY_WORDS)));
  const ways: Way[] = [];
  for (let at = 0; at < view.byteLength; at += 4 * WAY_WORDS) {
    ways.push({
      from: view.getUint32(at + 4 * WAY.from, true), to: view.getUint32(at + 4 * WAY.to, true),
      root: view.getUint32(at + 4 * WAY.root, true), perYear: view.getFloat32(at + 4 * WAY.perYear, true),
    });
  }
  return ways;
}
