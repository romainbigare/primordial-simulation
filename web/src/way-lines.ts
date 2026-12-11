// The long ways of the live map (way-join.ts), built from the ways' list (ways.ts) and the cells the takers stand in: when the list changes, as a task of
// the schedule in slices of `SLICE_MS` ms, and never while the view moves. A line goes through the point of each cell its herd's sign stands at
// (herd-places.ts `cellPoint`), so a sign sits on its line. No ground is needed: the cells' edges come from the takers' frames, kept as they come.
import { adultKgOf, pickOfSlot } from './herds';
import type { SlotLife, V2 } from './walk/walk-types';
import type { TakerCell } from './herds';
import { CellBox, cellPoint } from './herd-places';
import type { Line } from './line-list';
import { MOVE_REST_MS } from './map-policy';
import { Priority, schedule } from './schedule';
import { Chain, chainLines, crossesWet, joinWays } from './way-join';
import type { Way } from './ways';

/** A slice of the build takes this long at most, ms (a chain is the least that is made at once). */
export const SLICE_MS = 3;

/** What the page knows of a cell: its edges, and the latest slot of each starting kind that stood in it. */
interface Known { box: CellBox; slots: Map<number, SlotLife> }

/** The cells the takers' frames showed, kept as the map does not change them. */
export class KnownCells {
  private cells = new Map<number, Known>();
  /** How many cells are known (a build waits for more when a way ran through one that is not). */
  get size(): number { return this.cells.size; }

  /** Learn the cells of a frame of the takers. */
  learn(cells: TakerCell[]): void {
    for (const c of cells) {
      let k = this.cells.get(c.cell);
      if (!k) this.cells.set(c.cell, k = { box: c, slots: new Map() });
      // (Of each starting kind the lowest slot of the frame is the one its line goes through.)
      const seen = new Set<number>();
      for (const s of c.slots) {
        if (seen.has(s.root) && k.slots.get(s.root)!.slot <= s.slot) continue;
        k.slots.set(s.root, s); seen.add(s.root);
      }
    }
  }

  /** Forget all (a new world). */
  clear(): void { this.cells.clear(); }

  /** The middle of cell `cell`, in squares (none: the cell is not known). */
  middle(cell: number): V2 | null {
    const k = this.cells.get(cell);
    return k ? [(k.box.west + k.box.east) / 2, (k.box.north + k.box.south) / 2] : null;
  }

  /** The sign's place in cell `cell` of the herds of starting kind `root`, m from the map's corner (none: the cell is not known). */
  place(cell: number, root: number, wet: Uint8Array | null, w: number, cellM: number): V2 | null {
    const k = this.cells.get(cell);
    if (!k) return null;
    const { at, home } = cellPoint(k.box, k.slots.get(root)?.slot ?? 0, wet, w, cellM);
    return [at[0] * cellM + home[0], at[1] * cellM + home[1]];
  }

  /** The animal drawn for the herds of kind `root` in the first of `cells` that holds a slot of it (-1: none does). */
  animal(cells: number[], root: number): number {
    for (const c of cells) {
      const s = this.cells.get(c)?.slots.get(root);
      const pick = s ? pickOfSlot(adultKgOf(s), s.genes) : null;
      if (pick) return pick.first;
    }
    return -1;
  }

  /** Whether every cell of `ways` is known. */
  knowsAll(ways: Way[]): boolean { return ways.every(w => this.cells.has(w.from) && this.cells.has(w.to)); }
}

/** A build under way: the ways, their chains and how many are made into lines, and what the places are made from. */
interface Job { ways: Way[]; chains: Chain[]; next: number; lines: Line[]; wet: Uint8Array | null; w: number; cellM: number; known: number; places: Map<string, V2 | null> }

/** The long ways, built a slice at a time. */
export class WayLines {
  readonly cells = new KnownCells();
  private job: Job | null = null;
  private world: object | null = null;
  private task = 0;
  /** What the lines last put are of: the ways, the cells known when they were begun, and whether all the ways' cells were known. */
  private built: { ways: Way[]; known: number; complete: boolean } | null = null;
  private ways: Way[] = [];
  private wet: Uint8Array | null = null;
  private w = 0;
  private cellM = 0;

  /** `resting` says whether the view stands still; `put` takes the built lines. */
  constructor(private resting: () => boolean, private put: (lines: Line[]) => void) {}

  /** The ways of `world` are `ways` (a new array when the list changed) on a map `w` squares across of squares of `cellM` m, the squares `wet` holding standing
   * liquid; `cells` are the takers' cells of a new frame of them. A build is begun when the ways are new, or when cells came that a way ran through. */
  set(world: object, ways: Way[], cells: TakerCell[] | null, wet: Uint8Array | null, w: number, cellM: number): void {
    if (world !== this.world) { this.clear(); this.world = world; }
    if (cells) this.cells.learn(cells);
    this.wet = wet; this.w = w; this.cellM = cellM; this.ways = ways;
    const b = this.built;
    if (b && b.ways === ways && (b.complete || b.known === this.cells.size)) return;
    if (this.job && this.job.ways !== ways) this.job = null;
    if (!this.task && !this.job) this.task = schedule.after(0, this.step);
  }

  /** No world: nothing built, nothing kept. */
  clear(): void {
    if (!this.world) return;
    schedule.cancel(this.task); this.task = 0; this.job = null; this.built = null; this.ways = []; this.world = null; this.cells.clear();
    this.put([]);
  }

  /** One slice: the ways are joined (the first slice), then chains are placed and rounded until the slice is spent; the lines are put when whole. */
  private step = (): void => {
    this.task = 0;
    if (!this.resting()) { this.task = schedule.after(MOVE_REST_MS, this.step); return; }
    const until = performance.now() + SLICE_MS;
    const j: Job = this.job ??= { ways: this.ways, chains: joinWays(this.ways), next: 0, lines: [], wet: this.wet, w: this.w, cellM: this.cellM, known: this.cells.size, places: new Map() };
    const place = (c: number, root: number): V2 | null => {
      const key = `${c}:${root}`;
      if (!j.places.has(key)) j.places.set(key, this.cells.place(c, root, j.wet, j.w, j.cellM));
      return j.places.get(key)!;
    };
    const wet = j.wet, blocked = (a: V2, b: V2): boolean => wet !== null && crossesWet(wet, j.w, j.cellM, a, b);
    while (j.next < j.chains.length && performance.now() < until) {
      j.lines.push(...chainLines(j.chains[j.next++], place, (cells, root) => this.cells.animal(cells, root), blocked));
    }
    if (j.next < j.chains.length) { this.task = schedule.next(this.step, Priority.timer); return; }
    this.job = null;
    this.built = { ways: j.ways, known: j.known, complete: this.cells.knowsAll(j.ways) };
    this.put(j.lines);
    if (j.ways !== this.ways) this.set(this.world!, this.ways, null, this.wet, this.w, this.cellM);
  };
}
