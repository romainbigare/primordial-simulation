// The trails' spread (walk-nav.ts `spread`): Dijkstra's search outward from a goal over the nodes of a box, the cheapest way from every node to the goal, then the
// passes that start at each node added up along those ways. It reads the nodes as typed arrays made once for the search (the share of speed kept at each node, the
// cost of its ground, the work of each of its eight edges over the ground's rise) and keeps its numbers in buffers that the next search takes again, so a spread makes
// no object while it runs; it is made on the search core (walk-search.ts) as the way's search is.
import type { Flow, Spread, V2 } from './walk-types';
import { BestFirst, SEARCH_STEPS, type SearchBuffers } from './walk-search';

/** The edges out of a node, in the order the search takes them: the eight neighbours by row, then by column, the node itself left out. */
export const SPREAD_EDGES = 8;

/** The nodes of a spread: `bw` across and `bh` down, `node` m a side, `x0` and `y0` the first node on the map's lattice of that side; `share` the share of its speed a body keeps at each,
 * `weight` the cost of its ground (in 32 bits: the cost of a node is kept so), `rise` the work of each edge's metres over the ground's rise (`SPREAD_EDGES` a node, the metres taken in), `mass` the passes a year that start at each. */
export interface SpreadNodes { bw: number; bh: number; node: number; x0: number; y0: number; share: Float64Array; weight: Float32Array; rise: Float64Array; mass: Float64Array }

/** The edges of node (`bw` across) whose neighbours lie in the box, as `-1` where one does not: the offsets of the eight, by node. */
export function edgeNode(n: number, d: number, bw: number, bh: number): number {
  const mx = (n % bw) + SEARCH_STEPS[d][0], my = Math.floor(n / bw) + SEARCH_STEPS[d][1];
  return mx < 0 || my < 0 || mx >= bw || my >= bh ? -1 : my * bw + mx;
}

/** The metres of edge `d` over the work of a metre on the level, per node, from `height` (m, of each node): the rise's work of each edge, `SPREAD_EDGES` a node (NaN where the edge leaves the box). */
export function riseTable(bw: number, bh: number, node: number, height: Float64Array, climb: (slope: number) => number): Float64Array {
  const out = new Float64Array(bw * bh * SPREAD_EDGES).fill(NaN);
  for (let n = 0; n < bw * bh; n++) for (let d = 0; d < SPREAD_EDGES; d++) {
    const m = edgeNode(n, d, bw, bh);
    if (m < 0) continue;
    const run = Math.hypot(SEARCH_STEPS[d][0], SEARCH_STEPS[d][1]) * node;
    out[n * SPREAD_EDGES + d] = run * climb((height[m] - height[n]) / run);
  }
  return out;
}

export class SpreadSearch extends BestFirst implements Spread {
  private pending = 0;

  /** A search from node `goal` in `buf`, the numbers of one spread (it is the only one live in them). */
  constructor(private g: SpreadNodes, goal: number, buf: SearchBuffers) {
    super(buf, g.bw * g.bh);
    this.open(goal);
    // (Once every node that holds passes is opened, the rest hold none and no way to them is walked: the search stops.)
    for (let n = 0; n < g.mass.length; n++) if (g.mass[n] > 0) this.pending++;
  }

  protected reached(n: number): boolean {
    if (this.g.mass[n] > 0) this.pending--;
    return this.pending === 0;
  }

  /** Open up to `opens` nodes; true where the spread is done (the ground ran out, or every node that holds passes is opened). */
  run(opens: number): boolean { return this.search(opens) !== -2; }

  protected expand(n: number): void {
    const { bw, bh, share, weight, rise } = this.g, nx = n % bw, ny = (n - nx) / bw, wn = weight[n];
    for (let d = 0; d < SPREAD_EDGES; d++) {
      const mx = nx + SEARCH_STEPS[d][0], my = ny + SEARCH_STEPS[d][1];
      if (mx < 0 || my < 0 || mx >= bw || my >= bh) continue;
      const m = my * bw + mx;
      if (share[m] <= 0) continue;
      if (SEARCH_STEPS[d][0] !== 0 && SEARCH_STEPS[d][1] !== 0 && (share[ny * bw + mx] <= 0 || share[my * bw + nx] <= 0)) continue;
      this.relax(n, m, rise[n * SPREAD_EDGES + d] * 0.5 * (wn + weight[m]));
    }
  }

  flows(): Flow[] {
    const { cost, back, closed } = this.buf, { bw, node, x0, y0, mass } = this.g, size = bw * this.g.bh, held = new Float64Array(size), out: Flow[] = [], reached: number[] = [];
    const centre = (n: number): V2 => [(x0 + (n % bw) + 0.5) * node, (y0 + Math.floor(n / bw) + 0.5) * node];
    for (let n = 0; n < size; n++) if (closed[n]) { held[n] = mass[n]; reached.push(n); }
    // (The nodes from the farthest in: each passes on what it holds, and what came to it, to the node before it on its way.)
    reached.sort((m, n) => cost[n] - cost[m] || n - m);
    for (const n of reached) {
      const next = back[n];
      if (next < 0 || held[n] <= 0) continue;
      held[next] += held[n];
      out.push({ from: centre(n), to: centre(next), flow: held[n] });
    }
    return out;
  }
}
