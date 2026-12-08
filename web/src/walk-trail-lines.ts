// The trails read off a square's settled ways (walk-trails.ts): the cells of each way, and from the wear the lines where it shows.
import type { V2 } from './walk-types';
import type { Lattice } from './walk-lattice';

/** A way over a lattice: the cells it passes in order, the passes a year it takes, its length, m, and the width of its bodies, m. */
export interface TrailWay { cells: number[]; passes: number; length: number; widthM: number }
/** A trail: a line of points, m, the passes a year over it and the width of the bodies that use it, m. */
export interface Trail { points: V2[]; passes: number; widthM: number }

/** A line is looked at for its cells every this share of a cell. */
const CELL_STEP = 0.5;
/** A line is simplified to within this share of a cell of itself. */
const SIMPLIFY_CELLS = 0.5;
/** The ring about a drinking place, in cells, whose trails are counted. */
const RING_CELLS = 3;

/** The route of `way` (points, m) over `lattice`, taking `passes` a year of bodies `widthM` m wide. */
export function trailWayOf(lattice: Lattice, way: V2[], passes: number, widthM: number): TrailWay {
  const cells: number[] = [];
  let length = 0;
  for (let i = 0; i < way.length; i++) {
    const a = way[Math.max(i - 1, 0)], b = way[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]), steps = Math.max(Math.ceil(len / (CELL_STEP * lattice.cellM)), 1);
    length += len;
    for (let k = i === 0 ? 0 : 1; k <= steps; k++) {
      const c = lattice.cellOf([a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps]);
      if (cells[cells.length - 1] !== c) cells.push(c);
    }
  }
  return { cells, passes, length, widthM };
}

/** The trails of `routes` over the wear `wear`: the lines of the cells where it is `shows` passes a year or more (each stretch of
 * ground once, the first route to walk it taking it), simplified; their length, m; the share of the walking (passes times metres)
 * that goes over such cells; and for each of `banks` the trails that reach it (the arms of wear about it on a ring of `RING_CELLS`
 * cells). `traffic` and `widths` are the last round's passes a cell and passes times width. */
export function linesOf(routes: TrailWay[], wear: Lattice, traffic: Lattice, widths: Lattice, shows: number, banks: V2[]): { trails: Trail[]; lengthM: number; followShare: number; atWater: number[] } {
  const used = new Set<number>(), trails: Trail[] = [];
  let on = 0, all = 0;
  for (const r of routes) {
    let run: number[] = [];
    const flush = () => { const t = trailOf(run, wear, traffic, widths); if (t) trails.push(t); run = []; };
    r.cells.forEach((c, i) => {
      const shown = wear.data[c] >= shows;
      if (i > 0) {
        const a = r.cells[i - 1], from = wear.centre(a), to = wear.centre(c), step = Math.hypot(to[0] - from[0], to[1] - from[1]);
        all += r.passes * step;
        if (shown && wear.data[a] >= shows) on += r.passes * step;
        const key = Math.min(a, c) * wear.data.length + Math.max(a, c);
        if (shown && wear.data[a] >= shows && !used.has(key)) { used.add(key); if (!run.length) run.push(a); run.push(c); } else flush();
      }
    });
    flush();
  }
  const lines = trails.map(t => ({ ...t, points: simplifyLine(t.points, SIMPLIFY_CELLS * wear.cellM) }));
  return { trails: lines, lengthM: lines.reduce((s, t) => s + t.points.reduce((l, p, i) => (i ? l + Math.hypot(p[0] - t.points[i - 1][0], p[1] - t.points[i - 1][1]) : l), 0), 0), followShare: all > 0 ? on / all : 0, atWater: banks.map(b => armsAt(wear, wear.cellOf(b), shows)) };
}

/** The trail of a run of `cells` (none under two): its passes a year the wear's mean over them, its width the traffic's mean. */
function trailOf(cells: number[], wear: Lattice, traffic: Lattice, widths: Lattice): Trail | null {
  if (cells.length < 2) return null;
  const sum = (l: Lattice) => cells.reduce((s, c) => s + l.data[c], 0), passes = sum(traffic);
  return { points: cells.map(c => wear.centre(c)), passes: sum(wear) / cells.length, widthM: passes > 0 ? sum(widths) / passes : 0 };
}

/** The line `points` simplified to within `tolerance` m of itself (Douglas and Peucker 1973). */
export function simplifyLine(points: V2[], tolerance: number): V2[] {
  if (points.length < 3) return points;
  const a = points[0], b = points[points.length - 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let far = 0, at = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i], d = len > 0 ? Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / len : Math.hypot(p[0] - a[0], p[1] - a[1]);
    if (d > far) { far = d; at = i; }
  }
  return far <= tolerance ? [a, b] : [...simplifyLine(points.slice(0, at + 1), tolerance).slice(0, -1), ...simplifyLine(points.slice(at), tolerance)];
}

/** The trails that meet at cell `c`: the runs of worn cells (`shows` passes a year or more) along the ring of `RING_CELLS` cells about it. */
function armsAt(wear: Lattice, c: number, shows: number): number {
  const n = wear.n, cx = c % n, cy = Math.floor(c / n), r = RING_CELLS, cell = (x: number, y: number): number => (x < 0 || y < 0 || x >= n || y >= n ? -1 : y * n + x);
  const ring: number[] = [];
  for (let i = -r; i < r; i++) ring.push(cell(cx + i, cy - r));
  for (let i = -r; i < r; i++) ring.push(cell(cx + r, cy + i));
  for (let i = r; i > -r; i--) ring.push(cell(cx + i, cy + r));
  for (let i = r; i > -r; i--) ring.push(cell(cx - r, cy + i));
  const worn = ring.map(k => k >= 0 && wear.data[k] >= shows);
  return worn.filter((w, i) => w && !worn[(i + worn.length - 1) % worn.length]).length;
}
