// The one random source of the animals' walk (walk-types.ts): numbers drawn from a place and a stream, never from the clock,
// so a picture of a given moment is the same every time.

/** lib/draw.wgsl `lowbias`: a random word of grid cell (x, y) and stream k. */
export function lowbias(x: number, y: number, k: number): number {
  let h = (Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77) ^ Math.imul(k, 0xc2b2ae3d)) >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d) >>> 0; h ^= h >>> 15; h = Math.imul(h, 0x846ca68b) >>> 0; h ^= h >>> 16;
  return h >>> 0;
}

/** lib/draw.wgsl `unit`: a random number 0..1 of grid cell (x, y) and stream k. */
export const unit = (x: number, y: number, k: number): number => lowbias(x, y, k) / 4294967296;

/** The steps of the R2 sequence, the two-dimensional golden ratio's powers (Roberts 2018): point n is the fraction of n times
 * each, so the points spread evenly over a square however many are taken, and a new one leaves the others where they are. */
const R2_STEP = [0.7548776662466927, 0.5698402909980532];

/** Point `n` of the R2 sequence, 0..1 each way, shifted by the draws `shift` (0..1 each way). */
export function r2(n: number, shift: [number, number]): [number, number] {
  return [(shift[0] + n * R2_STEP[0]) % 1, (shift[1] + n * R2_STEP[1]) % 1];
}
