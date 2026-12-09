// A set of the map's squares, kept as flags: the squares a reader does not hold as they are (textures.ts), or all of them.

export class SquareSet {
  private flags = new Uint8Array(0);
  private every = false;

  /** Add the squares `squares`, or all of them (null). */
  add(squares: ArrayLike<number> | null): void {
    if (squares === null) { this.every = true; return; }
    if (this.every) return;
    let most = 0;
    for (let j = 0; j < squares.length; j++) most = Math.max(most, squares[j] + 1);
    if (most > this.flags.length) { const grown = new Uint8Array(most); grown.set(this.flags); this.flags = grown; }
    for (let j = 0; j < squares.length; j++) this.flags[squares[j]] = 1;
  }

  /** The squares in the set, ascending; null where it holds all. */
  list(): Uint32Array | null {
    if (this.every) return null;
    const out: number[] = [];
    this.flags.forEach((f, i) => { if (f) out.push(i); });
    return Uint32Array.from(out);
  }

  clear(): void {
    this.every = false;
    this.flags.fill(0);
  }
}
