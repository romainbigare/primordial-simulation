// The long ways, from the ways' list alone (ways.ts): the moves between cells that follow each other are joined into chains, each edge used once and
// in the direction the herds went, and a chain becomes a line through a point of each cell it passes, rounded by corner cutting so no line follows the
// grid of the squares. Pure: the same ways and places give the same lines.
import { LINE_WAY } from './layout';
import type { Line } from './line-list';
import { unit } from './walk/walk-seed';
import type { V2 } from './walk/walk-types';
import type { Way } from './ways';

/** A chain of cells the herds of one starting kind went through, in order, and the members a year of each move between two. */
export interface Chain { root: number; cells: number[]; perYear: number[] }

/** The rounds of corner cutting a line gets, and the share of each segment a cut takes from each end (Chaikin 1974). */
export const WAY_ROUNDS = 2, WAY_CUT = 0.25;
/** A line used by this many members a year (2 to this power) is used fully (a line's `used` is 1); fewer are used by the log of it. */
const USED_FULL_LOG2 = 12;
/** The streams of a line's seed (walk-seed.ts `unit`). */
const SEED_STREAM = 61;

/** The strongest first; the same strength by the cell it leaves and the cell it joins, so the order is fixed by the data. */
const byStrength = (a: Way, b: Way): number => b.perYear - a.perYear || a.from - b.from || a.to - b.to;

/** The ways joined into chains: of each starting kind, the chains start where no way comes in (the strongest first), then wherever a way is left
 * (a loop), and go on by the strongest way out of the cell they stand in that no chain has used. Each way is in one chain, in its direction. */
export function joinWays(ways: Way[]): Chain[] {
  const roots = [...new Set(ways.map(w => w.root))].sort((a, b) => a - b), chains: Chain[] = [];
  for (const root of roots) {
    const own = ways.filter(w => w.root === root && w.from !== w.to).sort(byStrength);
    const out = new Map<number, Way[]>(), into = new Set<number>(), used = new Set<Way>();
    for (const w of own) { into.add(w.to); (out.get(w.from) ?? out.set(w.from, []).get(w.from)!).push(w); }
    const run = (first: Way): void => {
      const chain: Chain = { root, cells: [first.from, first.to], perYear: [first.perYear] };
      used.add(first);
      for (let next = out.get(first.to)?.find(w => !used.has(w)); next; next = out.get(next.to)?.find(w => !used.has(w))) {
        used.add(next); chain.cells.push(next.to); chain.perYear.push(next.perYear);
      }
      chains.push(chain);
    };
    for (const w of own) if (!used.has(w) && !into.has(w.from)) run(w);
    for (const w of own) if (!used.has(w)) run(w);
  }
  return chains;
}

/** The points `p` cut at their corners `rounds` times: each segment gives the points a `WAY_CUT` of the way in from each end, the ends of the whole line stay. */
export function round(p: V2[], rounds = WAY_ROUNDS): V2[] {
  let pts = p;
  for (let r = 0; r < rounds && pts.length > 2; r++) {
    const out: V2[] = [pts[0]], last = pts.length - 2;
    for (let i = 0; i <= last; i++) {
      const [a, b] = [pts[i], pts[i + 1]];
      if (i > 0) out.push([a[0] + WAY_CUT * (b[0] - a[0]), a[1] + WAY_CUT * (b[1] - a[1])]);
      if (i < last) out.push([b[0] - WAY_CUT * (b[0] - a[0]), b[1] - WAY_CUT * (b[1] - a[1])]);
    }
    out.push(pts[pts.length - 1]);
    pts = out;
  }
  return pts;
}

/** How much a move of `perYear` members a year is used, 0 to 1 (the log of it). */
export const usedOf = (perYear: number): number => Math.min(Math.max(Math.log2(Math.max(perYear, 1)) / USED_FULL_LOG2, 0), 1);

/** A segment is sampled this often along its length, in squares, when it is tested against standing liquid. */
const SAMPLE_SQUARES = 0.2;

/** Whether the straight segment from `a` to `b` (m) touches a square that holds standing liquid (`wet`, a byte each, on a map `w` squares across of `cellM` m): it is
 * sampled along its length, ends included (a herd's point is on dry ground). */
export function crossesWet(wet: Uint8Array, w: number, cellM: number, a: V2, b: V2): boolean {
  const n = Math.max(Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (SAMPLE_SQUARES * cellM)), 1);
  for (let i = 0; i <= n; i++) {
    const x = a[0] + ((b[0] - a[0]) * i) / n, y = a[1] + ((b[1] - a[1]) * i) / n;
    if (wet[Math.floor(y / cellM) * w + Math.floor(x / cellM)]) return true;
  }
  return false;
}

/** The runs of the points `p` whose segments `blocked` does not stop: of two points or more each. */
export function runsOf(p: V2[], blocked: (a: V2, b: V2) => boolean): V2[][] {
  const runs: V2[][] = [];
  let run: V2[] = [p[0]];
  for (let i = 1; i < p.length; i++) {
    if (blocked(p[i - 1], p[i])) { if (run.length > 1) runs.push(run); run = [p[i]]; } else run.push(p[i]);
  }
  if (run.length > 1) runs.push(run);
  return runs;
}

/** The lines of `chain`: through `place` of each cell (m; none: the cell is not known), broken where a cell has no place, each of two points or more rounded.
 * `animalOf(cells, root)` says the animal that goes along (-1: none). A rounded line is cut where one of its segments is `blocked` (it crosses the sea). */
export function chainLines(chain: Chain, place: (cell: number, root: number) => V2 | null, animalOf: (cells: number[], root: number) => number, blocked: (a: V2, b: V2) => boolean = () => false): Line[] {
  const lines: Line[] = [];
  let start = 0;
  const flush = (end: number): void => {
    if (end - start < 1) return;
    const cells = chain.cells.slice(start, end + 1), perYear = chain.perYear.slice(start, end);
    const points = round(cells.map(c => place(c, chain.root)!));
    const mean = perYear.reduce((s, v) => s + Math.log2(Math.max(v, 1)), 0) / perYear.length;
    runsOf(points, blocked).forEach((run, k) => lines.push({
      key: `way:${chain.root}:${cells[0]}:${cells[cells.length - 1]}:${cells.length}:${k}`, points: run,
      seed: unit(cells[0], cells[cells.length - 1], SEED_STREAM + k), used: usedOf(2 ** mean), animal: animalOf(cells, chain.root), kind: LINE_WAY, herd: null,
    }));
  };
  for (let i = 0; i <= chain.cells.length; i++) {
    if (i < chain.cells.length && place(chain.cells[i], chain.root)) continue;
    flush(i - 1);
    start = i + 1;
  }
  return lines;
}
