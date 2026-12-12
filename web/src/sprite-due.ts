// The slots of the sprite layer by the time their key is due to be made again: a min-heap over slots with the position of each slot in
// it, so a slot is put in, moved and taken out in a few steps, and the soonest is read at once.

export class DueQueue {
  private readonly heap: Int32Array;
  private readonly at: Int32Array;
  private readonly due: Float64Array;
  private n = 0;

  /** A queue of the slots 0 to `slots` - 1. */
  constructor(slots: number) {
    this.heap = new Int32Array(slots);
    this.at = new Int32Array(slots).fill(-1);
    this.due = new Float64Array(slots);
  }

  get size(): number { return this.n; }

  /** The soonest due time, s (Infinity: none). */
  get soonest(): number { return this.n ? this.due[this.heap[0]] : Infinity; }

  /** The slot due soonest (-1: none). */
  get first(): number { return this.n ? this.heap[0] : -1; }

  /** The due time of `slot`, s (NaN: it is not in the queue). */
  dueOf(slot: number): number { return this.at[slot] < 0 ? NaN : this.due[slot]; }

  /** Put `slot` in at `dueS`, or move it there. */
  set(slot: number, dueS: number): void {
    this.due[slot] = dueS;
    if (this.at[slot] < 0) { this.heap[this.n] = slot; this.at[slot] = this.n++; }
    this.up(this.at[slot]);
    this.down(this.at[slot]);
  }

  /** Take `slot` out. */
  remove(slot: number): void {
    const i = this.at[slot];
    if (i < 0) return;
    const last = this.heap[--this.n];
    this.at[slot] = -1;
    if (last === slot) return;
    this.heap[i] = last;
    this.at[last] = i;
    this.up(i);
    this.down(this.at[last]);
  }

  private swap(i: number, j: number): void {
    const a = this.heap[i], b = this.heap[j];
    this.heap[i] = b; this.heap[j] = a; this.at[b] = i; this.at[a] = j;
  }

  private up(i: number): void {
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.due[this.heap[parent]] <= this.due[this.heap[i]]) return;
      this.swap(i, parent);
      i = parent;
    }
  }

  private down(i: number): void {
    for (;;) {
      const l = 2 * i + 1, r = l + 1;
      let m = i;
      if (l < this.n && this.due[this.heap[l]] < this.due[this.heap[m]]) m = l;
      if (r < this.n && this.due[this.heap[r]] < this.due[this.heap[m]]) m = r;
      if (m === i) return;
      this.swap(i, m);
      i = m;
    }
  }
}
