// The noise's gradients every program that draws noise reads: a table of random lattice gradients, made on the page.

/** The binding of the noise's gradients (draw.wgsl `noise_gradients`) and the lattice points a side of its table
 * (draw.wgsl `NOISE_SIDE`). */
export const NOISE_BINDING = 29, NOISE_SIDE = 256;
/** The noise's gradients (draw.wgsl `gradient_pair`): of each lattice point of the table, row by row, the two 16-bit
 * halves of its random word of stream 0 (draw.wgsl `lowbias`, lowbias32, Wellons 2018), each -1..1, then those of the
 * point east of it (the table wraps), four floats a texel. */
export function noiseTable(): Float32Array {
  const g = new Float32Array(2 * NOISE_SIDE * NOISE_SIDE);
  for (let y = 0; y < NOISE_SIDE; y++) for (let x = 0; x < NOISE_SIDE; x++) {
    let h = (Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77)) >>> 0;
    h ^= h >>> 16; h = Math.imul(h, 0x7feb352d) >>> 0; h ^= h >>> 15; h = Math.imul(h, 0x846ca68b) >>> 0; h ^= h >>> 16;
    g.set([((h & 0xffff) * 2) / 65535 - 1, ((h >>> 16) * 2) / 65535 - 1], 2 * (y * NOISE_SIDE + x));
  }
  const out = new Float32Array(4 * NOISE_SIDE * NOISE_SIDE);
  for (let y = 0; y < NOISE_SIDE; y++) for (let x = 0; x < NOISE_SIDE; x++) {
    const east = 2 * (y * NOISE_SIDE + (x + 1) % NOISE_SIDE), own = 2 * (y * NOISE_SIDE + x);
    out.set([g[own], g[own + 1], g[east], g[east + 1]], 4 * (y * NOISE_SIDE + x));
  }
  return out;
}
