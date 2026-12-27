// The cells' table of the live world (view/src/table.rs `Rows`, wasm/src/frames.rs `table`): a row of numbers for each cell
// of the world, which a square of the map reads from the cell that holds its centre (`of`). The worker sends the rows
// that differ from the table the page holds, and the page lays them in place, so the page's table is always the latest
// frame's whole.

/** The numbers a cell's row is made of (the tiles' meta: view/src/table.rs `ROW`, view/src/stands.rs `KIND_ROW`,
 * `PLACE_ROW`, `DEAD_ROW`). */
export interface RowShape { row: number; kind_row: number; place_row: number; dead_row: number }

/** Words before the ponds in a table the worker sends: the melting point, the kinds a cell holds, the cells, the ponds, the sun's height. */
const HEAD_WORDS = 5;

/** The sea is the lowest water body's level, or infinity when no body exists. */
export function seaLevel(levels: Float32Array): number {
  return levels.reduce((low, level) => (level < low ? level : low), Infinity);
}

export class CellTable {
  /** The melting point of the frozen cover, K (0: none). */
  melt = 0;
  /** The sun's height at noon in the frame's month, radians. */
  sun = 0;
  /** The kinds of cover a cell's row holds, and the numbers of a row. */
  kinds = 0;
  len = 0;
  /** The rows of all the cells, `len` numbers each, one after the other. */
  rows = new Float32Array(0);
  /** The level of each pond, m, and its fetch, m. */
  levels = new Float32Array(0);
  fetches = new Float32Array(0);
  /** The cells the last frame changed, ascending. */
  changed = new Uint32Array(0);
  /** How many tables were laid over this one: a reader tells a table it has read by it. */
  version = 0;
  /** Of each cell, the version at which its row last changed. */
  private stamp = new Uint32Array(0);
  /** Where the squares of cell `c` start in `squareList`, after those of the cells before it. */
  private start: Uint32Array = new Uint32Array(1);
  private squareList: Uint32Array = new Uint32Array(0);
  of: Uint32Array = new Uint32Array(0);

  /** `of`: the cell of each square of the map, row by row (wasm/src/frames.rs `squares`). */
  constructor(of: Uint32Array, private shape: RowShape) {
    this.regrid(of);
  }

  /** The cells of the squares are now `of` (they were cut as the ground rose, or put back by an undo): the rows held are
   * let go, and the next table (`apply`) is taken whole. */
  regrid(of: Uint32Array): void {
    this.of = of;
    this.rows = new Float32Array(0);
    const cells = of.reduce((m, c) => Math.max(m, c + 1), 0);
    this.start = new Uint32Array(cells + 1);
    of.forEach(c => this.start[c + 1]++);
    for (let c = 0; c < cells; c++) this.start[c + 1] += this.start[c];
    const next = this.start.slice(0, cells);
    this.squareList = new Uint32Array(of.length);
    of.forEach((c, i) => { this.squareList[next[c]++] = i; });
  }

  /** The squares (ascending) whose cells changed after version `since` (a reader's last). */
  squaresChanged(since: number): Uint32Array {
    const flag = new Uint8Array(this.of.length);
    for (let c = 0; c < this.stamp.length; c++) if (this.stamp[c] > since) for (let a = this.start[c]; a < this.start[c + 1]; a++) flag[this.squareList[a]] = 1;
    const out: number[] = [];
    flag.forEach((f, i) => { if (f) out.push(i); });
    return Uint32Array.from(out);
  }

  /** Where the kinds of a row start, where its patches' places do, and where their dead walls do. */
  get kindsAt(): number { return this.shape.row; }
  get placesAt(): number { return this.shape.row + this.kinds * this.shape.kind_row; }
  get deadAt(): number { return this.placesAt + this.shape.place_row; }

  /** Lay the table `words` the worker sent (wasm/src/frames.rs `table`) over the one held: the first numbers of every row, and
   * the rest of the rows that differ (all of them for a table of another shape). The cells whose rows changed are kept
   * (`changed`). */
  apply(words: ArrayBuffer): void {
    const u = new Uint32Array(words), f = new Float32Array(words), n = u[2], ponds = u[3], { row } = this.shape;
    const len = row + u[1] * this.shape.kind_row + this.shape.place_row + this.shape.dead_row, tail = len - row;
    const head = HEAD_WORDS + 2 * ponds, at = head + n * row, count = u[at], from = at + 1 + count;
    const kept = this.rows.length === n * len && this.len === len;
    if (!kept && count !== n) throw new Error('A table of changed rows came for another table than the one held.');
    if (!kept) this.rows = new Float32Array(n * len);
    const bits = new Uint32Array(this.rows.buffer, this.rows.byteOffset, this.rows.length), now = new Uint8Array(n);
    // (Copies: what is held does not keep the whole message alive.)
    this.melt = f[0];
    this.sun = f[4];
    this.levels = f.slice(HEAD_WORDS, HEAD_WORDS + ponds);
    this.fetches = f.slice(HEAD_WORDS + ponds, head);
    for (let c = 0; c < n; c++) {
      for (let k = 0; k < row; k++) if (bits[c * len + k] !== u[head + c * row + k]) { now[c] = 1; bits[c * len + k] = u[head + c * row + k]; }
    }
    for (let j = 0; j < count; j++) {
      const c = u[at + 1 + j];
      this.rows.set(f.subarray(from + j * tail, from + (j + 1) * tail), c * len + row);
      now[c] = 1;
    }
    this.changed = Uint32Array.from({ length: n }, (_, c) => c).filter(c => now[c]);
    this.kinds = u[1];
    this.len = len;
    this.version++;
    if (this.stamp.length !== n) this.stamp = new Uint32Array(n);
    this.changed.forEach(c => { this.stamp[c] = this.version; });
  }
}
