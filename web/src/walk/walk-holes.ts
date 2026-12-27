// The members a tool named dead (walk-source.ts `slay`): holes in the ranks of a slot of takers. A count of the world drops the top
// ranks, but the member a boot stood on is not the top one, so the page names it and the world's count catches up a frame later: the
// frame that carries the new count counts the holes in (the top rank is the count and the holes, `topOf`), the ranks above them stay as
// they were, and no birth or death shows for a hole. A hole is the identity of a member in its cell's own count (the cell, the slot, its
// starting kind, the rank in the cell), never a place in one frame's table. It lasts as long as the count has it below its top: a
// count that falls past it, or a slot that is gone, lets it go (`follow`), and a stroke that is undone takes its holes (`undo`). Where the
// cells change, a hole goes with its member's square (`recut`).
import { Recut, rowKey } from '../herds';

/** A member named dead: the cell, slot and starting kind of its group, its rank in the cell's own count (from 0), the real time it was named (s), the
 * number of the frame of takers received then (`Holes` clock: the frame after it carries the world's count that has it dead) and the stroke that named it. */
export interface Hole { cell: number; slot: number; root: number; rank: number; at: number; frame: number; stroke: number }

export class Holes {
  private slots = new Map<number, Hole[]>();
  /** Grows when the holes held change. */
  version = 0;

  /** `received` gives the number of frames of takers the page has received (it grows with each frame the world sends). */
  constructor(private readonly received: () => number) {}

  /** The number of frames of takers received now. */
  get now(): number { return this.received(); }

  /** Member `rank` of the cell's slot is named dead at real time `at` by stroke `stroke`. */
  name(cell: number, slot: number, root: number, rank: number, at: number, stroke: number): void {
    const key = rowKey(cell, slot, root), held = this.slots.get(key) ?? [];
    if (held.some(h => h.rank === rank)) return;
    this.slots.set(key, [...held, { cell, slot, root, rank, at, frame: this.received(), stroke }].sort((a, b) => a.rank - b.rank));
    this.version++;
  }

  /** Whether any member is named. */
  get any(): boolean { return this.slots.size > 0; }

  /** The holes of the cell's slot, by rank. */
  of(cell: number, slot: number, root: number): readonly Hole[] { return this.slots.get(rowKey(cell, slot, root)) ?? NONE; }

  /** The top rank of a slot of `n` members at frame `frame`: `n` and the holes of frames before it (the world's count of `frame` has them dead), each of which
   * stands among the ranks below the top (a hole above the top is none: its member is gone with the count). */
  topOf(cell: number, slot: number, root: number, n: number, frame: number): number {
    let top = n;
    for (const h of this.of(cell, slot, root)) if (h.frame < frame && h.rank <= top) top++;
    return top;
  }

  /** The count has come to frame `frame`, where `membersOf` gives a slot's members (none: the slot is gone from the world): the holes
   * of frames before it that are left above their slot's top, and all those of a slot that is gone, are let go. */
  follow(frame: number, membersOf: (cell: number, slot: number, root: number) => number | null): void {
    for (const [key, held] of this.slots) {
      const n = membersOf(held[0].cell, held[0].slot, held[0].root);
      let top = n ?? 0;
      const kept = held.filter(h => h.frame >= frame || (n !== null && h.rank <= top && (top++, true)));
      if (kept.length === held.length) continue;
      if (kept.length) this.slots.set(key, kept); else this.slots.delete(key);
      this.version++;
    }
  }

  /** The holes of cell `cell` and whether each is counted in the frames `was` and `is` (a name of them). */
  counted(cell: number, was: number, is: number): string {
    let out = '';
    for (const held of this.slots.values()) {
      for (const h of held) if (h.cell === cell) out += `${h.slot}:${h.root}:${h.rank}:${h.frame < was}${h.frame < is};`;
    }
    return out;
  }

  /** The holes stroke `stroke` named are let go (it was undone): they are returned. */
  undo(stroke: number): Hole[] {
    const gone: Hole[] = [];
    for (const [key, held] of this.slots) {
      gone.push(...held.filter(h => h.stroke === stroke));
      const kept = held.filter(h => h.stroke !== stroke);
      if (kept.length) this.slots.set(key, kept); else this.slots.delete(key);
    }
    if (gone.length) this.version++;
    return gone;
  }

  /** The cells changed: each hole goes to the cell and rank its member has now (`Recut.rank`). */
  recut(cells: Recut): void {
    const held = [...this.slots.values()].flat();
    this.slots.clear();
    for (const h of held) {
      const [cell, rank] = cells.rank(h.cell, h.rank), key = rowKey(cell, h.slot, h.root);
      this.slots.set(key, [...(this.slots.get(key) ?? []), { ...h, cell, rank }].sort((a, b) => a.rank - b.rank));
    }
    this.version++;
  }

  /** All holes are let go (a new world). */
  clear(): void { this.slots.clear(); this.version++; }
}

const NONE: readonly Hole[] = [];
