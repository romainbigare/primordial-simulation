// The numbers of a generation made from another: those of the generation held, with the squares that changed taken from the numbers of the world now (map-clock.ts `beginVersion`). A version of places keeps the
// season of the version shown, so only the squares it names may differ from it. Pure: no GPU, no DOM.
import { TABLE_PLANES } from './layout';

/** A block of a texture that holds a number of four channels for each square of the map: its first texel, and the texels from one row of squares to the next. */
export interface Block { at: number; stride: number }

/** Lay into `into` the numbers of the squares `squares` of the map (`w` squares across) from `from`, in each block of `blocks` (both arrays have the same layout). */
export function takeSquares(into: Float32Array | Uint16Array, from: Float32Array | Uint16Array, blocks: readonly Block[], w: number, squares: Uint32Array): void {
  for (const { at, stride } of blocks) for (const i of squares) {
    const k = 4 * (at + Math.floor(i / w) * stride + (i % w));
    for (let c = 0; c < 4; c++) into[k + c] = from[k + c];
  }
}

/** The numbers `data` of a field of two frames, `layers` layers of `n` numbers a frame, laid as `out` layers a frame (the layers added hold zeros). */
export function relayered(data: Uint16Array, n: number, layers: number, out: number): Uint16Array {
  const to = new Uint16Array(2 * out * n);
  for (let f = 0; f < 2; f++) to.set(data.subarray(f * layers * n, (f + 1) * layers * n), f * out * n);
  return to;
}

/** The live map's table of a map `w` x `h` squares, two frames of `rows` rows each: the planes of squares of `shown` (frames of `shownRows` rows) with the squares `squares` as `latest` has them, and the ponds' rows under the
 * planes as `latest` has them (the ground's tiles draw the ponds at the levels of now). */
export function patchedTable(shown: Float32Array, latest: Float32Array, w: number, h: number, shownRows: number, rows: number, squares: Uint32Array): Float32Array {
  const out = latest.slice(), planes = 4 * TABLE_PLANES * w * h, blocks: Block[] = [];
  for (let f = 0; f < 2; f++) {
    const from = 4 * f * shownRows * w;
    out.set(shown.subarray(from, from + planes), 4 * f * rows * w);
    for (let p = 0; p < TABLE_PLANES; p++) blocks.push({ at: (f * rows + p * h) * w, stride: w });
  }
  takeSquares(out, latest, blocks, w, squares);
  return out;
}
