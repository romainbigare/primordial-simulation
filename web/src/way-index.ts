// The ways of the last years (ways.ts) as a square's slot reads them: for a cell and a starting kind, the members a year that left it and that
// joined it, and the way of the strongest of each (a unit vector, x east, y south, from the cell's middle to the other's). The walk's trails are
// built from these (walk/walk-trails.ts), so a path follows what the herds did over the years, not last month's lots alone.
import type { V2 } from './walk/walk-types';
import type { Way } from './ways';

/** The members that went out of a cell and came into it, and the way of the strongest of each (none: 0, 0). */
export interface Moves { out: number; outWay: [number, number]; into: number; intoWay: [number, number] }

/** The ways of a list, by the cell they leave and the cell they join. `middle` says where a cell's middle is (squares; none: not known). */
export class WayIndex {
  private out = new Map<number, Way[]>();
  private into = new Map<number, Way[]>();
  /** Changes when the list does: what is built from the index is built again. */
  version = 0;
  private ways: Way[] | null = null;

  constructor(private middle: (cell: number) => V2 | null) {}

  /** The ways are now `ways` (the same array: nothing changes). */
  use(ways: Way[]): void {
    if (ways === this.ways) return;
    this.ways = ways;
    this.version++;
    this.out.clear(); this.into.clear();
    for (const w of ways) {
      (this.out.get(w.from) ?? this.out.set(w.from, []).get(w.from)!).push(w);
      (this.into.get(w.to) ?? this.into.set(w.to, []).get(w.to)!).push(w);
    }
  }

  /** An index of the ways `ways` alone, apart from this one (what is built ahead of the frame that uses them reads these). */
  apart(ways: Way[]): WayIndex {
    const index = new WayIndex(this.middle);
    index.use(ways);
    return index;
  }

  /** The moves of the cell `cell` (its middle `at`, squares) of the herds of starting kind `root`. */
  moves(cell: number, root: number, at: V2): Moves {
    const [out, outWay] = this.side(this.out.get(cell), root, at, w => w.to), [into, intoWay] = this.side(this.into.get(cell), root, at, w => w.from);
    return { out, outWay, into, intoWay };
  }

  /** The members a year of the ways `list` of kind `root`, and the way to the strongest's other end `other` (the lowest cell of equals). */
  private side(list: Way[] | undefined, root: number, at: V2, other: (w: Way) => number): [number, [number, number]] {
    let total = 0, best: Way | null = null;
    for (const w of list ?? []) {
      if (w.root !== root || w.from === w.to) continue;
      total += w.perYear;
      if (!best || w.perYear > best.perYear || (w.perYear === best.perYear && other(w) < other(best))) best = w;
    }
    const far = best ? this.middle(other(best)) : null, dx = far ? far[0] - at[0] : 0, dy = far ? far[1] - at[1] : 0, d = Math.hypot(dx, dy);
    return [total, d > 0 ? [dx / d, dy / d] : [0, 0]];
  }
}
