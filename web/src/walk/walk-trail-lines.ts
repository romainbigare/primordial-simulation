// The trails and paths read off a square's settled ways (walk-trails.ts): the cells of each way, and from the wear the lines where it shows.
import type { V2 } from './walk-types';
import type { Lattice } from './walk-lattice';

/** A step of the settled ways over a lattice: from cell `a` to cell `c`, `length` m, with `passes` a year of bodies `widthM` m wide, of the animal `animal` (its number in the baked order). */
export interface Step { a: number; c: number; passes: number; length: number; widthM: number; kind: WayKind; animal: number }
/** What a way is for: a walk to water, to a place of rest, or a month's move to an edge of the square (a forager's own legs wear none). */
export type WayKind = 'drink' | 'rest' | 'move';
/** A trail: a line of points, m, the passes a year over it, the width of the bodies that use it, m, and the animal whose passes are most of it. */
export interface Trail { points: V2[]; passes: number; widthM: number; animal: number }

/** A line is simplified to within this share of a cell of itself. */
const SIMPLIFY_CELLS = 0.5;
/** The ring about a drinking place, in cells, whose trails are counted. */
const RING_CELLS = 3;

/** What a square's wear is made of and what shows of it: the trails (worn to the ground's cover) and the paths (worn enough to be seen as lines). */
export interface Lines { trails: Trail[]; paths: Trail[]; lengthM: number; followShare: number; atWater: number[]; byKind: Record<WayKind, number> }

/** The trails and the paths of `steps` over the wear `wear`: the worn cells (`shows` passes a year or more for the trails, `pathShows` for the
 * paths) that the steps make a net of ground; a line is a stretch of it between two meetings or ends, simplified. Also the metres of trail; the
 * share of the walking (passes times metres) that goes over worn cells; the share of the wear (passes times metres) each kind of walk makes; and
 * for each of `banks` the trails that reach it (the arms of wear about it on a ring of `RING_CELLS` cells). `traffic` and `widths` are the last
 * round's passes a cell and passes times width. */
export function linesOf(steps: Step[], wear: Lattice, traffic: Lattice, widths: Lattice, shows: number, pathShows: number, banks: V2[]): Lines {
  const byKind: Record<WayKind, number> = { drink: 0, rest: 0, move: 0 };
  let all = 0;
  for (const r of steps) { all += r.passes * r.length; byKind[r.kind] += r.passes * r.length; }
  for (const k of Object.keys(byKind) as WayKind[]) byKind[k] = all > 0 ? byKind[k] / all : 0;
  const by = animalTraffic(steps, wear.data.length), linesAt = (at: number): { lines: Trail[]; on: number } => {
    const { net, on } = netOf(steps, wear, at);
    const lines = chainsOf(net).map(cells => trailOf(cells, wear, traffic, widths, by)).filter((t): t is Trail => t !== null).map(t => ({ ...t, points: simplifyLine(t.points, SIMPLIFY_CELLS * wear.cellM) }));
    return { lines, on };
  };
  const trails = linesAt(shows), paths = linesAt(pathShows);
  const lengthM = trails.lines.reduce((s, t) => s + t.points.reduce((l, p, i) => (i ? l + Math.hypot(p[0] - t.points[i - 1][0], p[1] - t.points[i - 1][1]) : l), 0), 0);
  return { trails: trails.lines, paths: paths.lines, lengthM, followShare: all > 0 ? trails.on / all : 0, atWater: banks.map(b => armsAt(wear, wear.cellOf(b), shows)), byKind };
}

/** The net of cells (cell to the cells it joins) the steps run over where the wear is `shows` passes a year or more, and the walking (passes times metres) on it. */
function netOf(steps: Step[], wear: Lattice, shows: number): { net: Map<number, Set<number>>; on: number } {
  const net = new Map<number, Set<number>>();
  let on = 0;
  for (const r of steps) {
    if (wear.data[r.a] < shows || wear.data[r.c] < shows) continue;
    on += r.passes * r.length;
    for (const [p, q] of [[r.a, r.c], [r.c, r.a]]) { if (!net.has(p)) net.set(p, new Set()); net.get(p)!.add(q); }
  }
  return { net, on };
}

/** The passes of the last round over each cell, of each animal (the animals in the order of their numbers). */
function animalTraffic(steps: Step[], cells: number): [number, Float64Array][] {
  const by = new Map<number, Float64Array>();
  for (const r of steps) {
    let t = by.get(r.animal);
    if (!t) by.set(r.animal, (t = new Float64Array(cells)));
    t[r.a] += r.passes;
  }
  return [...by.entries()].sort((p, q) => p[0] - q[0]);
}

/** The chains of cells of a net (cell to the cells it joins): each runs from a cell that is an end or a meeting (not two joins) to the
 * next, each join once; what is left is rings, taken from any cell. */
function chainsOf(net: Map<number, Set<number>>): number[][] {
  const done = new Set<number>(), chains: number[][] = [], key = (a: number, c: number) => Math.min(a, c) * 1e7 + Math.max(a, c);
  const follow = (start: number, first: number): number[] => {
    const chain = [start];
    let prev = start, at = first;
    while (!done.has(key(prev, at))) {
      done.add(key(prev, at));
      chain.push(at);
      const next = [...net.get(at)!].filter(n => n !== prev);
      if (net.get(at)!.size !== 2 || next.length !== 1) break;
      prev = at; at = next[0];
    }
    return chain;
  };
  const cells = [...net.keys()].sort((a, b) => a - b);
  for (const pass of [0, 1]) for (const c of cells) {
    if (pass === 0 && net.get(c)!.size === 2) continue;
    for (const n of [...net.get(c)!].sort((a, b) => a - b)) if (!done.has(key(c, n))) chains.push(follow(c, n));
  }
  return chains;
}

/** The trail of a run of `cells` (none under two): its passes a year the wear's mean over them, its width the traffic's mean, its animal the one whose traffic over them is most (the lowest number of equals; -1 where none walks). */
function trailOf(cells: number[], wear: Lattice, traffic: Lattice, widths: Lattice, by: [number, Float64Array][]): Trail | null {
  if (cells.length < 2) return null;
  const sum = (l: Lattice) => cells.reduce((s, c) => s + l.data[c], 0), passes = sum(traffic);
  let animal = -1, most = 0;
  for (const [a, t] of by) { const w = cells.reduce((s, c) => s + t[c], 0); if (w > most) { animal = a; most = w; } }
  return { points: cells.map(c => wear.centre(c)), passes: sum(wear) / cells.length, widthM: passes > 0 ? sum(widths) / passes : 0, animal };
}

/** The line `points` simplified to within `tolerance` m of itself (Douglas and Peucker 1973). */
function simplifyLine(points: V2[], tolerance: number): V2[] {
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
