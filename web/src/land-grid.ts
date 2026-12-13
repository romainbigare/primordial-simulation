// Small grids of the live map (land.ts): boxes of samples and rows of them, and the table's squares of sea and land.
import type { Box } from './gpu';
import type { Steps } from './month-stage';

/** The squares a step of a loop over the map takes (a step says them: month-stage.ts). */
const SQUARES_A_STEP = 128;

/** The open low ground freezes cell by cell, and its cells are blocks of squares (8 km: the core's coarse low ground), so
 * an open sea square's ice and temperature are drawn blurred over the open sea squares about it, by a Gaussian of
 * `SEA_BLUR` squares out to `SEA_REACH`: the ice's edge follows a smooth field through the blocks' values, and the same
 * ice is drawn on the mean. */
const SEA_BLUR = 1.5, SEA_REACH = 4;

/** The rows [from, to) that hold the rows `a` and `b` (null: none). */
export function rowsOf(a: [number, number], b: [number, number] | null): [number, number] {
  return b ? [Math.min(a[0], b[0]), Math.max(a[1], b[1])] : a;
}

/** The box that holds boxes `a` and `b` (null: none). */
export function boxOf(a: Box | null, b: Box | null): Box | null {
  if (!a || !b) return a ?? b;
  const x0 = Math.min(a[0], b[0]), y0 = Math.min(a[1], b[1]);
  return [x0, y0, Math.max(a[0] + a[2], b[0] + b[2]) - x0, Math.max(a[1] + a[3], b[1] + b[3]) - y0];
}

/** Run `f` on each sample of box `box` (null: none) of a grid `across` wide, row by row. */
export function forBox(box: Box | null, across: number, f: (k: number) => void): void {
  if (!box) return;
  const [x0, y0, w, h] = box;
  for (let y = y0; y < y0 + h; y++) for (let k = y * across + x0; k < y * across + x0 + w; k++) f(k);
}

/** The open sea squares' ground temperature and ice (the first plane's second and fourth numbers) of the table `data`, `w`
 * x `h` squares, `open` 1 where open sea, blurred over the open sea squares about each (`SEA_BLUR`). */
export function* blurSea(data: Float32Array, open: ArrayLike<number>, w: number, h: number): Steps<void> {
  const k = Array.from({ length: 2 * SEA_REACH + 1 }, (_, d) => Math.exp(-0.5 * ((d - SEA_REACH) / SEA_BLUR) ** 2));
  const was = data.slice(0, 4 * w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (i % SQUARES_A_STEP === SQUARES_A_STEP - 1) yield SQUARES_A_STEP;
    if (open[i] <= 0) continue;
    let t = 0, ice = 0, sum = 0;
    for (let dy = -SEA_REACH; dy <= SEA_REACH; dy++) for (let dx = -SEA_REACH; dx <= SEA_REACH; dx++) {
      const yy = y + dy, xx = x + dx;
      if (yy < 0 || yy >= h || xx < 0 || xx >= w) continue;
      const j = yy * w + xx, wt = k[dx + SEA_REACH] * k[dy + SEA_REACH] * open[j];
      if (wt <= 0) continue;
      t += wt * was[4 * j + 1]; ice += wt * was[4 * j + 3]; sum += wt;
    }
    data[4 * i + 1] = t / sum; data[4 * i + 3] = ice / sum;
  }
}

/** Planes `planes` (a number a square) of the map's `w` x `h` squares with the squares marked in `other` (1 where
 * marked) taken from the nearest squares not marked, ring by ring (each the mean of its neighbours already found). The
 * open low ground is cells of 8 km, whose numbers are their liquid surface's: the land a coastal square of one holds is
 * the land's, so no 8 km square of the sea's numbers shows on a coast. */
export function* fromLand(planes: ArrayLike<number>[], other: ArrayLike<number>, w: number, h: number): Steps<Float32Array[]> {
  const out = planes.map(p => Float32Array.from(p)), known = new Uint8Array(w * h), sum = [0, 0, 0];
  for (let i = 0; i < w * h; i++) known[i] = other[i] ? 0 : 1;
  // The ring found next: the squares not known with a known one about them, each once (`queued`).
  const queued = new Uint8Array(w * h);
  let ring: number[] = [];
  const queueAbout = (i: number) => {
    const x = i % w, y = (i / w) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy, j = yy * w + xx;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h || known[j] || queued[j]) continue;
      queued[j] = 1; ring.push(j);
    }
  };
  for (let i = 0; i < w * h; i++) {
    if (known[i]) queueAbout(i);
    if (i % SQUARES_A_STEP === SQUARES_A_STEP - 1) yield SQUARES_A_STEP;
  }
  let seen = 0;
  while (ring.length) {
    // Each square of the ring takes the mean of its neighbours known before the ring, then all of them are known.
    for (const i of ring) {
      if (++seen % SQUARES_A_STEP === 0) yield SQUARES_A_STEP;
      const x = i % w, y = (i / w) | 0;
      let n = 0;
      sum[0] = sum[1] = sum[2] = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy, j = yy * w + xx;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h || !known[j]) continue;
        out.forEach((p, c) => (sum[c] += p[j]));
        n++;
      }
      out.forEach((p, c) => (p[i] = sum[c] / n));
    }
    const done = ring;
    ring = [];
    for (const i of done) known[i] = 1;
    for (const i of done) {
      queueAbout(i);
      if (++seen % SQUARES_A_STEP === 0) yield SQUARES_A_STEP;
    }
  }
  return out;
}
