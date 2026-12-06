// The ground herds choose their ways over (web/shaders/lib/herd_ground.wgsl, which the GPU reads; herd-way.ts reads the same
// bytes on the CPU, so both choose the same ways): of each map square a grid of `GRID` x `GRID` cells, a byte each (whether
// liquid an animal hides in stands in it, how steep it is, how lush), and up to `SHORES` places on its shores where a herd
// drinks, made from the tiles of the ground the page holds (ground.ts `groundAt`), each cell read at its middle (and for
// liquid at its corners too, so a pond's edge that cuts a cell marks it). A square's
// ground is made when it is first asked for and kept while the tiles it was read from stay the same, and, where it holds
// a pond, the ponds' levels (`HerdGrounds`).
import type { GroundPoint } from './ground';

/** Mirrors of lib/herd_ground.wgsl: the cells across a square's side, the shore places a square holds at most, and the
 * byte of a cell of no tile (flat, dry, of middling lushness). */
export const GRID = 16, SHORES = 4, GROUND_NONE = 128;
/** The rise over run a step of a cell's steepness stands for (its seven steps reach 0.35, 19°, and over). */
const STEEP_STEP = 0.05;
/** Mirrors of lush.wgsl: the wetness index at which ground is as lush as the mean, and the weight of a unit of it. */
const LUSH_TWI_MID = 7.5, LUSH_TWI = 0.8;
/** Mirror of herd_marks.wgsl `HIDDEN_M`: an animal hides a little in liquid from the first depth, m, and wholly from the
 * second (no herd is there; a cell holding such is wet); and the depth of the waterline a herd drinks at, m: where an
 * animal's drink finds liquid ahead (herd_poses.wgsl: `dry_of` under 0.5, halfway between the two). */
export const HIDDEN_M = [0.02, 0.12];
const DRINK_M = 0.07;
/** The halvings that find a waterline between a dry and a wet point of the grid (the last within a few centimetres). */
const SHORE_STEPS = 12;
/** The widest bank a herd drinks at, m: from where liquid first hides an animal a little (`HIDDEN_M[0]`) to where its head
 * finds liquid (`DRINK_M`). A herd stands back of the waterline by most of its head's reach (herd_flock.wgsl `SHORE_BACK`),
 * so on such a bank an animal over a metre long stands in liquid that hides under a third of it. */
const BANK_MOST = 3;
/** How far either way of a waterline its slope of depth is read, m (the way to the liquid there). */
const NORMAL_M = 6;
/** The points across a square's side at which the tiles a square's ground was read from are told (`HerdGrounds`). */
const PROBES = 3;

/** A square's ground: its cells' bytes, row by row, and its shore places, four numbers each: m from the square's corner
 * (x, y) and the unit vector to the liquid (0, 0: none). */
export interface SquareGround { cells: Uint8Array; shores: Float32Array }
/** What the ground is read from: the ground at a point, m from the map's corner (null: no tile holds it), what tile it is
 * read from there (a new one each time a tile is made again) and the ponds' levels read (a new array each time they change). */
export interface GroundSource { groundAt(x: number, y: number): GroundPoint | null; readsOf(x: number, y: number): object | null; readonly pondLevels: Float32Array }

/** The ground of square (sx, sy) of a map of `cellM` m squares, read from `at` (m from the map's corner). */
export function squareGround(at: (x: number, y: number) => GroundPoint | null, sx: number, sy: number, cellM: number): SquareGround {
  const c = cellM / GRID, place = (i: number, j: number): [number, number] => [(i + 0.5) * c, (j + 0.5) * c];
  const read = (x: number, y: number) => at(sx * cellM + x, sy * cellM + y);
  const points = Array.from({ length: GRID * GRID }, (_, k) => read(...place(k % GRID, Math.floor(k / GRID))));
  const point = (i: number, j: number) => (i >= 0 && j >= 0 && i < GRID && j < GRID ? points[j * GRID + i] : null);
  const corners = Array.from({ length: (GRID + 1) ** 2 }, (_, k) => read((k % (GRID + 1)) * c, Math.floor(k / (GRID + 1)) * c));
  const wetAt = (p: GroundPoint | null) => !!p && p.liquid >= HIDDEN_M[1];
  const cells = new Uint8Array(GRID * GRID).fill(GROUND_NONE);
  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) {
      const p = point(i, j);
      if (!p) continue;
      // Its slope from its neighbours either way (one way at the square's edge or where no tile holds the other).
      const across = [[point(i - 1, j), point(i + 1, j)], [point(i, j - 1), point(i, j + 1)]].map(([a, b]) => (a && b ? (b.h - a.h) / (2 * c) : a ? (p.h - a.h) / c : b ? (b.h - p.h) / c : 0));
      const steep = Math.min(7, Math.floor(Math.hypot(across[0], across[1]) / STEEP_STEP));
      const lush = Math.min(15, Math.max(0, Math.floor(8 + 8 * Math.tanh(LUSH_TWI * (p.twi - LUSH_TWI_MID)))));
      const wet = wetAt(p) || [0, 1, GRID + 1, GRID + 2].some(o => wetAt(corners[j * (GRID + 1) + i + o]));
      cells[j * GRID + i] = (wet ? 1 : 0) | steep << 1 | lush << 4;
    }
  }
  return { cells, shores: shoresOf(read, points, place) };
}

/** The shore places of a square whose grid's points are `points` (read again by `read` between them): of each dry point
 * next to a wet one, the waterline between them where a drinking head finds liquid (`DRINK_M`), where the bank before it
 * (from `HIDDEN_M[0]`) is `BANK_MOST` wide at most; the first found, then each the farthest from those taken, `SHORES` at
 * most; each with the way to the liquid. */
function shoresOf(read: (x: number, y: number) => GroundPoint | null, points: (GroundPoint | null)[], place: (i: number, j: number) => [number, number]): Float32Array {
  // Where between a dry point `a` and a wet one `b` the liquid first reaches `depth`.
  const line = (a: [number, number], b: [number, number], depth: number): [number, number] => {
    for (let s = 0; s < SHORE_STEPS; s++) {
      const mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if ((read(...mid)?.liquid ?? 0) >= depth) b = mid; else a = mid;
    }
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };
  const found: number[][] = [];
  for (let k = 0; k < GRID * GRID; k++) {
    const p = points[k], i = k % GRID, j = Math.floor(k / GRID);
    if (!p || p.liquid >= HIDDEN_M[0]) continue;
    for (const [di, dj] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      const q = i + di >= 0 && j + dj >= 0 && i + di < GRID && j + dj < GRID ? points[(j + dj) * GRID + i + di] : null;
      if (!q || q.liquid < HIDDEN_M[1]) continue;
      const wet = place(i + di, j + dj), edge = line(place(i, j), wet, HIDDEN_M[0]), drink = line(edge, wet, DRINK_M);
      if (Math.hypot(drink[0] - edge[0], drink[1] - edge[1]) <= BANK_MOST) found.push([...drink, di, dj]);
    }
  }
  const shores = new Float32Array(4 * SHORES), taken: number[][] = [];
  while (taken.length < SHORES && taken.length < found.length) {
    const far = (f: number[]) => Math.min(...taken.map(t => Math.hypot(f[0] - t[0], f[1] - t[1])));
    taken.push(taken.length ? found.reduce((best, f) => (far(f) > far(best) ? f : best)) : found[0]);
  }
  // The way to the liquid: down the waterline's own slope of depth (`NORMAL_M` either way), else along the grid.
  const depth = (x: number, y: number) => read(x, y)?.liquid ?? 0;
  taken.forEach(([x, y, di, dj], k) => {
    const g = [depth(x + NORMAL_M, y) - depth(x - NORMAL_M, y), depth(x, y + NORMAL_M) - depth(x, y - NORMAL_M)], n = Math.hypot(g[0], g[1]);
    shores.set(n > 0 ? [x, y, g[0] / n, g[1] / n] : [x, y, di, dj], 4 * k);
  });
  return shores;
}

/** The grounds of a map's squares as asked for (`of`), each kept while what it was read from stays the same. */
export class HerdGrounds {
  private kept = new Map<number, { ground: SquareGround; reads: (object | null)[]; levels: Float32Array | null }>();
  constructor(private source: GroundSource, private w: number, private cellM: number) {}

  /** The ground of square (sx, sy). */
  of(sx: number, sy: number): SquareGround {
    const key = sy * this.w + sx, reads: (object | null)[] = [], held = this.kept.get(key);
    for (let k = 0; k < PROBES * PROBES; k++) reads.push(this.source.readsOf((sx + ((k % PROBES) + 0.5) / PROBES) * this.cellM, (sy + (Math.floor(k / PROBES) + 0.5) / PROBES) * this.cellM));
    if (held && held.reads.every((r, k) => r === reads[k]) && (held.levels === null || held.levels === this.source.pondLevels)) return held.ground;
    let ponded = false;
    const ground = squareGround((x, y) => {
      const p = this.source.groundAt(x, y);
      ponded ||= !!p?.ponded;
      return p;
    }, sx, sy, this.cellM);
    this.kept.set(key, { ground, reads, levels: ponded ? this.source.pondLevels : null });
    return ground;
  }
}

/** The grounds of the herds of each source of the ground (the page's tiles), shared by all that ask for them. */
const shared = new WeakMap<GroundSource, HerdGrounds>();
export function herdGroundsOf(source: GroundSource, w: number, cellM: number): HerdGrounds {
  return shared.get(source) ?? shared.set(source, new HerdGrounds(source, w, cellM)).get(source)!;
}
