// Where a kind lives, as a soft field over the ground for the time-lapse (lapse-view.ts): the members each square holds, spread over
// the ground by a smooth kernel, so the field has no edge at a square's border (the squares are the core's bookkeeping, not places
// on the ground). Pure functions of numbers, so a test can ask the field itself.

/** A place with members: where (m from the map's corner) and how many. */
export interface Spot { x: number; y: number; n: number }

/** A grid of samples over the ground: `w` x `h` samples, the first at (`x0`, `y0`) m and each `step` m from the one before, in
 * rows from the north. */
export interface Grid { w: number; h: number; x0: number; y0: number; step: number; v: Float32Array }

/** A spot's members spread over this many square widths round it (the kernel's radius). */
export const KERNEL_SQUARES = 2.2;

/** The kernel: 1 at its middle, 0 at the radius `reach` and beyond, with its slope and its curvature 0 there too, so it has neither
 * an edge nor a corner (Wendland's functions are of this kind: a cubic in the squared distance). */
export function kernel(r: number, reach: number): number {
  const q = 1 - (r * r) / (reach * reach);
  return q > 0 ? q * q * q : 0;
}

/** A grid of `w` x `h` samples `step` m apart from (`x0`, `y0`), all 0. */
export function emptyGrid(w: number, h: number, x0: number, y0: number, step: number): Grid {
  return { w, h, x0, y0, step, v: new Float32Array(w * h) };
}

/** Add `spots` to `grid`: each spreads its members over `reach` m by the kernel (the field is the sum of the spots' kernels). */
export function splat(grid: Grid, spots: Spot[], reach: number): void {
  const { w, h, x0, y0, step, v } = grid;
  for (const s of spots) {
    if (s.n <= 0) continue;
    const i0 = Math.max(Math.ceil((s.x - reach - x0) / step), 0), i1 = Math.min(Math.floor((s.x + reach - x0) / step), w - 1);
    const j0 = Math.max(Math.ceil((s.y - reach - y0) / step), 0), j1 = Math.min(Math.floor((s.y + reach - y0) / step), h - 1);
    if (i1 < i0 || j1 < j0) continue;
    const across: number[] = [];
    for (let i = i0; i <= i1; i++) across.push((x0 + i * step - s.x) ** 2);
    for (let j = j0; j <= j1; j++) {
      const dy = (y0 + j * step - s.y) ** 2;
      for (let i = i0; i <= i1; i++) v[j * w + i] += s.n * kernel(Math.sqrt(across[i - i0] + dy), reach);
    }
  }
}

/** The sum of the kernel over a lattice of squares `side` m apart, at a lattice point: what a field of one member in each square holds
 * (a field is divided by it to read members a square). */
export function latticeSum(side: number): number {
  const reach = KERNEL_SQUARES * side, n = Math.ceil(KERNEL_SQUARES);
  let sum = 0;
  for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) sum += kernel(Math.hypot(i * side, j * side), reach);
  return sum;
}

/** Whether every point of the straight line from `a` to `b` (m from the map's corner), its ends and one every `every` m between, lies on a
 * square that is not wet: `wet` holds each square's flag (1 wet) in rows of `w` squares of `h` rows, each `side` m. Points off the map count
 * as the nearest square. */
export function lineIsDry(a: [number, number], b: [number, number], every: number, wet: Uint8Array, w: number, h: number, side: number): boolean {
  const n = Math.max(Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / every), 1);
  for (let k = 0; k <= n; k++) {
    const sx = Math.min(Math.max(Math.floor((a[0] + ((b[0] - a[0]) * k) / n) / side), 0), w - 1);
    const sy = Math.min(Math.max(Math.floor((a[1] + ((b[1] - a[1]) * k) / n) / side), 0), h - 1);
    if (wet[sy * w + sx]) return false;
  }
  return true;
}

/** How much of its opacity a patch keeps in a view `viewPx` css px across where a square takes `squarePx` css px: all up to `fullPx`, then
 * easing down by the logarithm of the square's width to none at the view's width (never nearer than twice `fullPx`). A function of the view only. */
export function patchShare(squarePx: number, viewPx: number, fullPx: number): number {
  const end = Math.max(viewPx, 2 * fullPx);
  if (squarePx <= fullPx) return 1;
  if (squarePx >= end) return 0;
  const x = Math.log(squarePx / fullPx) / Math.log(end / fullPx);
  return 1 - x * x * (3 - 2 * x);
}
