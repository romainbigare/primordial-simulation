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

/** The numbers a search keeps for each cell of its box, in arrays that a later search takes again (`begin`) instead of making new ones:
 * a cell's numbers count only where its mark is the search's own (`gen`), so no array is cleared. Of a search that is done with them
 * (a way's); a search that goes on over frames (a spread) has an arena of its own. */
export class Arena {
  cost = new Float64Array(0);
  back = new Int32Array(0);
  /** The mark of the search that last set a cell's `cost` and `back`, and of the one that closed it. */
  seen = new Uint32Array(0);
  closed = new Uint32Array(0);
  /** The work of a cell's own (`Grid.nodeCost`), and the mark of the search that worked it out. */
  weight = new Float32Array(0);
  weighed = new Uint32Array(0);
  /** The open cells' heap: guided work, and cell. */
  heapF: number[] = [];
  heapN: number[] = [];
  /** The mark of the search the arrays are taken for now. */
  gen = 0;

  /** Take the arrays for a search over `size` cells (the mark of it is `gen`). */
  begin(size: number): void {
    if (this.cost.length < size) {
      this.cost = new Float64Array(size); this.back = new Int32Array(size); this.weight = new Float32Array(size);
      this.seen = new Uint32Array(size); this.closed = new Uint32Array(size); this.weighed = new Uint32Array(size);
      this.gen = 0;
    }
    this.heapF.length = 0;
    this.heapN.length = 0;
    this.gen++;
  }
}

export class GridSearch {
  private readonly gen: number;

  /** A search of `of` from cell `start`, its numbers in `a`, which `begin` was told its size just now. */
  constructor(private of: SearchOf, start: number, private a: Arena) {
    this.gen = a.gen;
    this.a.seen[start] = this.gen; this.a.cost[start] = 0; this.a.back[start] = -1;
    this.push(of.guide(start), start);
  }

  /** The least work found to cell `n` from the start (Infinity: none yet). */
  costOf(n: number): number { return this.a.seen[n] === this.gen ? this.a.cost[n] : Infinity; }

  /** The cell before `n` on the least way found to it (-1: none). */
  backOf(n: number): number { return this.a.seen[n] === this.gen ? this.a.back[n] : -1; }

  /** Whether cell `n` has been opened: the least work to it is final. */
  opened(n: number): boolean { return this.a.closed[n] === this.gen; }

  /** Open up to `opens` cells, stopping at the first that `stop` takes (that cell is opened and returned); -1 where the cells
   * ran out, -2 where the opens did. */
  run(opens: number, stop: (n: number) => boolean): number {
    const a = this.a, gen = this.gen;
    for (let spent = 0; a.heapN.length; ) {
      if (spent >= opens) return -2;
      const n = this.pop();
      if (a.closed[n] === gen) continue;
      a.closed[n] = gen;
      spent++;
      if (stop(n)) return n;
      this.of.expand(n, (m, c) => {
        if (a.closed[m] === gen) return;
        const g = a.cost[n] + c;
        if (g < this.costOf(m)) { a.seen[m] = gen; a.cost[m] = g; a.back[m] = n; this.push(g + this.of.guide(m), m); }
      });
    }
    return -1;
  }

  private push(f: number, n: number): void {
    const hf = this.a.heapF, hn = this.a.heapN;
    hf.push(f); hn.push(n);
    for (let c = hf.length - 1; c > 0;) {
      const p = (c - 1) >> 1;
      if (hf[p] <= hf[c]) break;
      [hf[p], hf[c]] = [hf[c], hf[p]];
      [hn[p], hn[c]] = [hn[c], hn[p]];
      c = p;
    }
  }

  private pop(): number {
    const hf = this.a.heapF, hn = this.a.heapN, top = hn[0], lastF = hf.pop()!, lastN = hn.pop()!;
    if (hf.length) {
      hf[0] = lastF; hn[0] = lastN;
      for (let c = 0;;) {
        let m = c;
        for (let k = 2 * c + 1; k <= 2 * c + 2; k++) if (k < hf.length && hf[k] < hf[m]) m = k;
        if (m === c) break;
        [hf[m], hf[c]] = [hf[c], hf[m]];
        [hn[m], hn[c]] = [hn[c], hn[m]];
        c = m;
      }
    }
    return top;
  }
}
