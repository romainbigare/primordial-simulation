// The one best-first search over the nodes of a box of ground (walk-nav.ts): the ways' A* (`WaySearch`: a guide, the straight distance to the goal) and the trails' spread
// (walk-spread.ts `SpreadSearch`: Dijkstra's from a goal outward, no guide) are both made on this core. It keeps the open nodes in a binary heap of typed arrays and counts the nodes it
// opens, not the clock, so what it finds is the same each time; it stops after the opens it is given and goes on from where it stopped when asked again. The numbers of a search
// are in buffers that a later search takes again, so a search makes no object while it runs.
import type { Grid, Texel } from './walk-nav-law';
import { climbRatio } from './walk-nav-law';
import type { V2 } from './walk-types';

/** The edges out of a node, in the order a search takes them: the eight neighbours by row, then by column, the node itself left out. */
export const SEARCH_STEPS: [number, number][] = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];

/** The numbers a search keeps for each node of its box and for its heap, in arrays that the next search takes again (`begin`). A search that goes on over frames (a spread) has buffers
 * of its own; a way's is done before it returns, so one set serves all of them. */
export class SearchBuffers {
  cost = new Float64Array(0);
  back = new Int32Array(0);
  closed = new Uint8Array(0);
  /** The work of a node's own (a way's search works it out when it first reads the node: NaN until then). */
  weight = new Float32Array(0);
  heapF = new Float64Array(0);
  heapN = new Int32Array(0);

  /** Take the arrays for a search over `size` nodes: costs unknown, nothing closed. */
  begin(size: number): void {
    if (this.cost.length < size) {
      this.cost = new Float64Array(size); this.back = new Int32Array(size); this.closed = new Uint8Array(size); this.weight = new Float32Array(size);
      this.heapF = new Float64Array(size); this.heapN = new Int32Array(size);
    }
    this.cost.fill(Infinity, 0, size);
    this.closed.fill(0, 0, size);
    this.weight.fill(NaN, 0, size);
  }
}

export abstract class BestFirst {
  private heapSize = 0;

  /** A search over `size` nodes in `buf` (a subclass opens its start node, `open`, once its own numbers are made). */
  constructor(protected buf: SearchBuffers, size: number) { buf.begin(size); }

  /** The nodes' edges: for each neighbour that can be reached, `relax(n, m, work)`. */
  protected abstract expand(n: number): void;
  /** A lower bound of the work from node `n` to the goal (0: none). */
  protected guide(_n: number): number { return 0; }
  /** Whether the search is done once node `n` is opened (the first that this takes ends `run`). */
  protected reached(_n: number): boolean { return false; }

  protected open(start: number): void {
    this.buf.cost[start] = 0; this.buf.back[start] = -1;
    this.push(this.guide(start), start);
  }

  /** The least work found to node `n` from the start (Infinity: none yet). */
  costOf(n: number): number { return this.buf.cost[n]; }

  /** The node before `n` on the least way found to it (-1: none). */
  backOf(n: number): number { return this.buf.cost[n] === Infinity ? -1 : this.buf.back[n]; }

  /** Open up to `opens` nodes, stopping at the first that `reached` takes (that node is opened and returned); -1 where the nodes ran out, -2 where the opens did. */
  search(opens: number): number {
    const { closed } = this.buf;
    for (let spent = 0; this.heapSize > 0; ) {
      if (spent >= opens) return -2;
      const n = this.pop();
      if (closed[n]) continue;
      closed[n] = 1;
      spent++;
      if (this.reached(n)) return n;
      this.expand(n);
    }
    return -1;
  }

  /** Node `m` is reached from node `n` at `work` more: kept where it is the least work found, and opened later (unless it is already closed). */
  protected relax(n: number, m: number, work: number): void {
    if (this.buf.closed[m]) return;
    const g = this.buf.cost[n] + work;
    if (g < this.buf.cost[m]) { this.buf.cost[m] = g; this.buf.back[m] = n; this.push(g + this.guide(m), m); }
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

/** A way's A* from node `start` to node `goal` over `g`: the work of a node's own is `weigh` of its texel, read when it is first reached; the guide is the straight distance to the goal's middle. */
export class WaySearch extends BestFirst {
  private readonly tx: number;
  private readonly ty: number;

  constructor(buf: SearchBuffers, private g: Grid, private weigh: (t: Texel) => number, start: number, private goal: number) {
    super(buf, g.size);
    [this.tx, this.ty] = g.centre(goal);
    this.open(start);
  }

  protected guide(n: number): number {
    const g = this.g, cx = (g.x0 + (n % g.bw) + 0.5) * g.node, cy = (g.y0 + Math.floor(n / g.bw) + 0.5) * g.node;
    return Math.hypot(cx - this.tx, cy - this.ty);
  }

  protected reached(n: number): boolean { return n === this.goal; }

  private weightOf(n: number): number {
    const w = this.buf.weight;
    if (Number.isNaN(w[n])) w[n] = this.weigh(this.g.read(n));
    return w[n];
  }

  /** The edges out of node `n` (eight neighbours, no corner cut through a wall): to each, the work of the way between the nodes' middles (`climbRatio` and the nodes' own work). */
  protected expand(n: number): void {
    const g = this.g, nx = n % g.bw, ny = Math.floor(n / g.bw), here = g.read(n);
    for (const [dx, dy] of SEARCH_STEPS) {
      const mx = nx + dx, my = ny + dy, m = my * g.bw + mx;
      if (mx < 0 || my < 0 || mx >= g.bw || my >= g.bh) continue;
      const there = g.read(m);
      if (there.share <= 0 || (dx !== 0 && dy !== 0 && (g.read(ny * g.bw + mx).share <= 0 || g.read(my * g.bw + nx).share <= 0))) continue;
      const run = Math.hypot(dx, dy) * g.node, slope = (there.h - here.h) / run;
      this.relax(n, m, run * climbRatio(slope) * 0.5 * (this.weightOf(n) + this.weightOf(m)));
    }
  }

  /** The way found, from the goal back through `backOf`, as the middles of its nodes from the start's. */
  nodes(): number[] {
    const way: number[] = [];
    for (let n = this.backOf(this.goal); n >= 0; n = this.backOf(n)) way.push(n);
    return way;
  }
}

/** The middle of node `n` of `g`, m. */
export const centreOf = (g: Grid, n: number): V2 => [(g.x0 + (n % g.bw) + 0.5) * g.node, (g.y0 + Math.floor(n / g.bw) + 0.5) * g.node];
