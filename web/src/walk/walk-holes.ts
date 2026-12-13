// The members a tool named dead (walk-source.ts `slay`): holes in the ranks of a slot of takers of a square. A count of the world drops
// the top ranks, but the member a boot stood on is not the top one, so the page names it and the world's count catches up a frame
// later: the frame that carries the new count counts the holes in (the top rank is the count and the holes, `topOf`), the ranks above
// them stay as they were, and no birth or death shows for a hole. A hole stays for good: its rank is a body that is gone.

/** A member named dead: its rank in its slot of its square (from 0), the real time it was named (s) and the frame of takers it was named
 * in (`Holes.frame` then): the frame after it carries the world's count that has it dead. */
export interface Hole { rank: number; at: number; frame: number }

export class Holes {
  private slots = new Map<string, Hole[]>();

  /** `frame` gives the number of the frame of takers now (it grows with each frame the world sends). */
  constructor(private readonly frame: () => number) {}

  /** The number of the frame of takers now. */
  get now(): number { return this.frame(); }

  private key(sx: number, sy: number, row: number): string { return `${sx}:${sy}:${row}`; }

  /** Member `rank` of slot `row` of square (sx, sy) is named dead at real time `at`. */
  name(sx: number, sy: number, row: number, rank: number, at: number): void {
    const key = this.key(sx, sy, row), held = this.slots.get(key) ?? [];
    if (held.some(h => h.rank === rank)) return;
    this.slots.set(key, [...held, { rank, at, frame: this.frame() }].sort((a, b) => a.rank - b.rank));
  }

  /** The holes of slot `row` of square (sx, sy), by rank. */
  of(sx: number, sy: number, row: number): readonly Hole[] { return this.slots.get(this.key(sx, sy, row)) ?? NONE; }

  /** The top rank of a slot of `n` members at frame `frame`: `n` and the holes the world's count of that frame has in (those named before it),
   * each of which stands among the ranks below the top (a hole above the top is no hole: its members are gone with the count). */
  topOf(sx: number, sy: number, row: number, n: number, frame: number): number {
    let top = n;
    for (const h of this.of(sx, sy, row)) if (h.frame < frame && h.rank <= top) top++;
    return top;
  }

  /** All holes are let go (a new world). */
  clear(): void { this.slots.clear(); }
}

const NONE: readonly Hole[] = [];
