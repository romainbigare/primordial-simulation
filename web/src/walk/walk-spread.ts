// The trails' spread (walk-nav.ts `spread`): Dijkstra's search outward from a goal over the nodes of a box, the cheapest way from every node to the goal, then the
// passes that start at each node added up along those ways. It reads the nodes as typed arrays made once for the search (the share of speed kept at each node, the
// cost of its ground, the work of each of its eight edges over the ground's rise) and keeps its numbers in buffers that the next search takes again, so a spread makes
// no object while it runs. Its edges, their order and the order of its heap are those of the way's search (walk-search.ts), so it finds the same ways.
import type { Flow, Spread, V2 } from './walk-types';

/** The edges out of a node, in the order the search takes them: the eight neighbours by row, then by column, the node itself left out. */
export const SPREAD_EDGES = 8;
const SPREAD_STEPS: [number, number][] = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];

/** The numbers a spread keeps for each node and its heap of open nodes, in arrays that the next spread takes again (a spread that goes on over slices holds them: one at a time). */
export class SpreadBuffers {
  cost = new Float64Array(0);
  back = new Int32Array(0);
  closed = new Uint8Array(0);
  held = new Float64Array(0);
  heapF = new Float64Array(0);
  heapN = new Int32Array(0);
  /** Take the arrays for a search over `size` nodes: costs unknown, nothing closed. */
  begin(size: number): void {
    if (this.cost.length < size) {
      this.cost = new Float64Array(size); this.back = new Int32Array(size); this.closed = new Uint8Array(size); this.held = new Float64Array(size);
      this.heapF = new Float64Array(size); this.heapN = new Int32Array(size);
    }
    this.cost.fill(Infinity, 0, size);
    this.closed.fill(0, 0, size);
  }
}

/** The nodes of a spread: `bw` across and `bh` down, `node` m a side, `x0` and `y0` the first node on the map's lattice of that side; `share` the share of its speed a body keeps at each,
 * `weight` the cost of its ground (in 32 bits: the cost of a node is kept so), `rise` the work of each edge's metres over the ground's rise (`SPREAD_EDGES` a node, the metres taken in), `mass` the passes a year that start at each. */
export interface SpreadNodes { bw: number; bh: number; node: number; x0: number; y0: number; share: Float64Array; weight: Float32Array; rise: Float64Array; mass: Float64Array }

/** The edges of node (`bw` across) whose neighbours lie in the box, as `-1` where one does not: the offsets of the eight, by node. */
export function edgeNode(n: number, d: number, bw: number, bh: number): number {
  const mx = (n % bw) + SPREAD_STEPS[d][0], my = Math.floor(n / bw) + SPREAD_STEPS[d][1];
  return mx < 0 || my < 0 || mx >= bw || my >= bh ? -1 : my * bw + mx;
}

/** The metres of edge `d` over the work of a metre on the level, per node, from `height` (m, of each node): the rise's work of each edge, `SPREAD_EDGES` a node (NaN where the edge leaves the box). */
export function riseTable(bw: number, bh: number, node: number, height: Float64Array, climb: (slope: number) => number): Float64Array {
  const out = new Float64Array(bw * bh * SPREAD_EDGES).fill(NaN);
  for (let n = 0; n < bw * bh; n++) for (let d = 0; d < SPREAD_EDGES; d++) {
    const m = edgeNode(n, d, bw, bh);
    if (m < 0) continue;
    const run = Math.hypot(SPREAD_STEPS[d][0], SPREAD_STEPS[d][1]) * node;
    out[n * SPREAD_EDGES + d] = run * climb((height[m] - height[n]) / run);
  }
  return out;
}

export class SpreadSearch implements Spread {
  private heapSize = 0;
  private pending = 0;

  /** A search from node `goal`; `buf` begun for the nodes' count by the caller's `SpreadBuffers`. */
  constructor(private g: SpreadNodes, goal: number, private buf: SpreadBuffers) {
    buf.begin(g.bw * g.bh);
    buf.cost[goal] = 0; buf.back[goal] = -1;
    this.push(0, goal);
    // (Once every node that holds passes is opened, the rest hold none and no way to them is walked: the search stops.)
    for (let n = 0; n < g.mass.length; n++) if (g.mass[n] > 0) this.pending++;
  }

  run(opens: number): boolean {
    const { cost, back, closed } = this.buf, { bw, bh, share, weight, rise, mass } = this.g;
    for (let spent = 0; this.heapSize > 0 && this.pending > 0; ) {
      if (spent >= opens) return false;
      const n = this.pop();
      if (closed[n]) continue;
      closed[n] = 1;
      spent++;
      if (mass[n] > 0) this.pending--;
      const nx = n % bw, ny = (n - nx) / bw, here = cost[n], wn = weight[n];
      for (let d = 0; d < SPREAD_EDGES; d++) {
        const mx = nx + SPREAD_STEPS[d][0], my = ny + SPREAD_STEPS[d][1];
        if (mx < 0 || my < 0 || mx >= bw || my >= bh) continue;
        const m = my * bw + mx;
        if (share[m] <= 0 || closed[m]) continue;
        if (SPREAD_STEPS[d][0] !== 0 && SPREAD_STEPS[d][1] !== 0 && (share[ny * bw + mx] <= 0 || share[my * bw + nx] <= 0)) continue;
        const g = here + rise[n * SPREAD_EDGES + d] * 0.5 * (wn + weight[m]);
        if (g < cost[m]) { cost[m] = g; back[m] = n; this.push(g, m); }
      }
    }
    return true;
  }

  flows(): Flow[] {
    const { cost, back, closed, held } = this.buf, { bw, node, x0, y0, mass } = this.g, size = bw * this.g.bh, out: Flow[] = [], reached: number[] = [];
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

  private push(f: number, n: number): void {
    const hf = this.buf.heapF, hn = this.buf.heapN;
    let c = this.heapSize++;
    while (c > 0) {
      const p = (c - 1) >> 1;
      if (hf[p] <= f) break;
      hf[c] = hf[p]; hn[c] = hn[p];
      c = p;
    }
    hf[c] = f; hn[c] = n;
  }

  private pop(): number {
    const hf = this.buf.heapF, hn = this.buf.heapN, top = hn[0], last = --this.heapSize;
    if (last > 0) {
      const f = hf[last], n = hn[last];
      let c = 0;
      for (;;) {
        let m = 2 * c + 1;
        if (m >= last) break;
        if (m + 1 < last && hf[m + 1] < hf[m]) m++;
        if (!(hf[m] < f)) break;
        hf[c] = hf[m]; hn[c] = hn[m];
        c = m;
      }
      hf[c] = f; hn[c] = n;
    }
    return top;
  }
}
