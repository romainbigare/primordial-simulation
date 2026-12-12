// The rows of a list on a row store (live-rows.ts): the list says which ids it holds and what each row is; a row that is the same as the one
// the store holds is not touched, a row of an id the list let go is cleared and freed. So a change of a list costs the bytes of the rows that
// changed and nothing else. An all-zero row is no sign and no line: every reader of a store reads it as empty.
import type { RowStore } from './live-rows';
import { liveS } from './live-time';

/** The bytes of rows a layer sends to the card in a frame at most (a list's change then takes a few frames). */
export const ROW_BYTES_MOST = 256 * 1024;

/** The real time `s` (seconds) as a row holds it: wrapped (live-time.ts); -1 stays -1 (none). */
export const rowTime = (s: number): number => (s < 0 ? -1 : liveS(s * 1000));

export class RowSync {
  /** The slot each id holds, and the first slot above all of them. */
  private slots = new Map<number, number>();
  private next = new Set<number>();
  private scratch: Float32Array;
  /** The first slot above every slot in use: the rows to draw. */
  top = 0;

  constructor(private store: RowStore) { this.scratch = new Float32Array(4 * store.texelsARow); }

  /** The store holds the rows of `ids` and no other: `fill(i, row)` writes the row of `ids[i]` (a zeroed row to write into). An id the store has
   * no room for is left out. */
  set(ids: ArrayLike<number>, fill: (i: number, row: Float32Array) => void): void {
    const { store, scratch, next } = this;
    next.clear();
    for (let i = 0; i < ids.length; i++) {
      const slot = store.slotOf(ids[i]);
      if (slot < 0) continue;
      this.slots.set(ids[i], slot);
      next.add(ids[i]);
      scratch.fill(0);
      fill(i, scratch);
      const row = store.row(slot);
      if (!same(row, scratch)) { row.set(scratch); store.touch(slot); }
    }
    for (const [id, slot] of this.slots) {
      if (next.has(id)) continue;
      const row = store.row(slot);
      if (row.some(v => v !== 0)) { row.fill(0); store.touch(slot); }
      store.free(id);
      this.slots.delete(id);
    }
    this.top = 0;
    for (const slot of this.slots.values()) this.top = Math.max(this.top, slot + 1);
  }
}

/** Whether two rows hold the same numbers. */
function same(a: Float32Array, b: Float32Array): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
