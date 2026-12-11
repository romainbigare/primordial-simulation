// A square of the map as a lattice of cells (the trails' wear, walk-trails.ts): a number a cell, read and written by the metres
// from the map's north-west corner.
import type { V2 } from './walk-types';

export class Lattice {
  readonly n: number;
  readonly data: Float32Array;

  /** The lattice of the square whose north-west corner is (`x0`, `y0`), `side` m a side, in cells of about `cellM` m. */
  constructor(readonly x0: number, readonly y0: number, readonly side: number, cellM: number) {
    this.n = Math.max(Math.round(side / cellM), 1);
    this.data = new Float32Array(this.n * this.n);
  }

  /** The metres a cell takes. */
  get cellM(): number { return this.side / this.n; }

  /** The cell that holds the point (held to the square's edge). */
  cellOf(p: V2): number { return this.cellAt(p[0], p[1]); }

  /** The cell that holds the point (`x`, `y`). */
  cellAt(x: number, y: number): number {
    const m = this.cellM, i = Math.min(Math.max(Math.floor((x - this.x0) / m), 0), this.n - 1), j = Math.min(Math.max(Math.floor((y - this.y0) / m), 0), this.n - 1);
    return j * this.n + i;
  }

  /** The middle of cell `c`, m. */
  centre(c: number): V2 {
    const m = this.cellM;
    return [this.x0 + ((c % this.n) + 0.5) * m, this.y0 + (Math.floor(c / this.n) + 0.5) * m];
  }

  /** The value at the point. */
  at(x: number, y: number): number { return this.data[this.cellAt(x, y)]; }
}
