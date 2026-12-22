// The members a tool named dead (walk-source.ts `slay`): holes in the ranks of a slot of takers. A count of the world drops the top
// ranks, but the member a boot stood on is not the top one, so the page names it and the world's count catches up a frame later: the
// frame that carries the new count counts the holes in (the top rank is the count and the holes, `topOf`), the ranks above them stay as
// they were, and no birth or death shows for a hole. A hole is the identity of a member in its cell's own count (the cell, the slot, its
// starting kind, the rank in the cell), never a place in one frame's table. It lasts as long as the count has it below its top: a
// count that falls past it, or a slot that is gone, lets it go (`prune`, `sweep`), and a stroke that is undone takes its holes (`undo`).
import { rowKey } from '../herds';

/** A member named dead: the cell, slot and starting kind of its group, its rank in the cell's own count (from 0), the real time it was named (s), the
 * number of the frame of takers received then (`Holes` clock: the frame after it carries the world's count that has it dead) and the stroke that named it. */
export interface Hole { cell: number; slot: number; root: number; rank: number; at: number; frame: number; stroke: number }

export class Holes {
  private slots = new Map<string, Hole[]>();

  /** `received` gives the number of frames of takers the page has received (it grows with each frame the world sends). */
  constructor(private readonly received: () => number) {}

  /** The number of frames of takers received now. */
  get now(): number { return this.received(); }

  /** Member `rank` of the cell's slot is named dead at real time `at` by stroke `stroke`. */
  name(cell: number, slot: number, root: number, rank: number, at: number, stroke: number): void {
    const key = rowKey(cell, slot, root), held = this.slots.get(key) ?? [];
    if (held.some(h => h.rank === rank)) return;
    this.slots.set(key, [...held, { cell, slot, root, rank, at, frame: this.received(), stroke }].sort((a, b) => a.rank - b.rank));
  }

  /** The holes of the cell's slot, by rank. */
  /** Whether any member is named. */
  get any(): boolean { return this.slots.size > 0; }

  of(cell: number, slot: number, root: number): readonly Hole[] { return this.slots.get(rowKey(cell, slot, root)) ?? NONE; }

  /** The top rank of a slot of `n` members at frame `frame`: `n` and the holes of frames before it (the world's count of `frame` has them dead), each of which
   * stands among the ranks below the top (a hole above the top is none: its member is gone with the count). */
  topOf(cell: number, slot: number, root: number, n: number, frame: number): number {
    let top = n;
    for (const h of this.of(cell, slot, root)) if (h.frame < frame && h.rank <= top) top++;
    return top;
  }

  /** The holes of frames before `frame` that a slot of `n` members leaves above its top are let go: their ranks went with the count. */
  prune(cell: number, slot: number, root: number, n: number, frame: number): void {
    const key = rowKey(cell, slot, root), held = this.of(cell, slot, root);
    let top = n;
    const kept = held.filter(h => (h.frame >= frame ? true : h.rank <= top && (top++, true)));
    if (kept.length !== held.length) this.slots.set(key, kept);
  }

  /** The holes of frames before `frame` of every slot not in `live` (the keys of `rowKey`) are let go: the slot is gone from the world. */
  sweep(live: ReadonlySet<string>, frame: number): void {
    for (const [key, held] of this.slots) {
      const kept = held.filter(h => h.frame >= frame || live.has(key));
      if (kept.length) this.slots.set(key, kept); else this.slots.delete(key);
    }
  }

  /** The holes stroke `stroke` named are let go (it was undone): they are returned. */
  undo(stroke: number): Hole[] {
    const gone: Hole[] = [];
    for (const [key, held] of this.slots) {
      gone.push(...held.filter(h => h.stroke === stroke));
      const kept = held.filter(h => h.stroke !== stroke);
      if (kept.length) this.slots.set(key, kept); else this.slots.delete(key);
    }
    return gone;
  }

  /** All holes are let go (a new world). */
  clear(): void { this.slots.clear(); }
}

const NONE: readonly Hole[] = [];
