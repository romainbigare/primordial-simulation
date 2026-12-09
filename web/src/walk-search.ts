// A best-first search over the cells of a rectangle of ground (walk-nav.ts): the one search a way (A*, with the straight
// distance to the goal as its guide) and the trails' spread (Dijkstra's, from a goal outward, no guide) are both made by. It
// holds the open cells in a binary heap and counts the cells it opens, not the clock, so what it finds is the same each time;
// it stops after the opens it is given and goes on from where it stopped when asked again.

/** What a search is of: its cells (`bw` across, `bh` down, numbered along the rows), the edges out of a cell (`expand`, which
 * calls `relax(m, c)` for each neighbour `m` it can reach at work `c` more) and its guide (`guide`: a lower bound of the work
 * from a cell to the goal; 0 for none). */
export interface SearchOf {
  size: number;
  expand(n: number, relax: (m: number, c: number) => void): void;
  guide(n: number): number;
}

export class GridSearch {
  /** The least work found to each cell from the start, and the cell before it on that way (-1: none). */
  readonly cost: Float64Array;
  readonly back: Int32Array;
  private readonly done: Uint8Array;
  private readonly heap: [number, number][] = [];

  constructor(private of: SearchOf, start: number) {
    this.cost = new Float64Array(of.size).fill(Infinity);
    this.back = new Int32Array(of.size).fill(-1);
    this.done = new Uint8Array(of.size);
    this.cost[start] = 0;
    this.push(of.guide(start), start);
  }

  /** Whether cell `n` has been opened: the least work to it is final. */
  opened(n: number): boolean { return this.done[n] === 1; }

  /** Open up to `opens` cells, stopping at the first that `stop` takes (that cell is opened and returned); -1 where the cells
   * ran out, -2 where the opens did. */
  run(opens: number, stop: (n: number) => boolean): number {
    for (let spent = 0; this.heap.length; ) {
      if (spent >= opens) return -2;
      const n = this.pop();
      if (this.done[n]) continue;
      this.done[n] = 1;
      spent++;
      if (stop(n)) return n;
      this.of.expand(n, (m, c) => {
        if (this.done[m]) return;
        const g = this.cost[n] + c;
        if (g < this.cost[m]) { this.cost[m] = g; this.back[m] = n; this.push(g + this.of.guide(m), m); }
      });
    }
    return -1;
  }

  private push(f: number, n: number): void {
    const h = this.heap;
    h.push([f, n]);
    for (let c = h.length - 1; c > 0;) {
      const p = (c - 1) >> 1;
      if (h[p][0] <= h[c][0]) break;
      [h[p], h[c]] = [h[c], h[p]];
      c = p;
    }
  }

  private pop(): number {
    const h = this.heap, top = h[0][1], last = h.pop()!;
    if (h.length) {
      h[0] = last;
      for (let c = 0;;) {
        let m = c;
        for (const k of [2 * c + 1, 2 * c + 2]) if (k < h.length && h[k][0] < h[m][0]) m = k;
        if (m === c) break;
        [h[m], h[c]] = [h[c], h[m]];
        c = m;
      }
    }
    return top;
  }
}
