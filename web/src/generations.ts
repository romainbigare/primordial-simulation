// The generations of what a month publishes to the card and the plates read (the cover's table and field): a publish makes the next
// generation due, a whole version names the latest when it begins (`adopt`), a version of places one made from another with some squares anew (`derive`), a plate reads the generation its version names and no other, and
// only the generations of the versions that can still draw plates are kept (`release`). So no plate is drawn of two months of one input,
// whatever is published between two of its slices.

export class Generations<G extends { id: number }> {
  private list: G[] = [];
  private issued = 0;
  /** The number of the latest generation made of a publish (`adopt`). */
  private latest = 0;
  /** Whether a publish came since the last generation was made (the first adoption always makes one). */
  private due = true;

  /** Something was published: the next adoption makes a new generation. */
  published(): void { this.due = true; }

  /** The number of the latest generation, made by `make` (given its number) where a publish came since the last was made. */
  adopt(make: (id: number) => G): number {
    if (this.due || !this.get(this.latest)) { this.list.push(make(++this.issued)); this.latest = this.issued; this.due = false; }
    return this.latest;
  }

  /** A generation made from another (`make`, given its number), which is no publish's: the next adoption still takes the latest publish. Its number. */
  derive(make: (id: number) => G): number {
    this.list.push(make(++this.issued));
    return this.issued;
  }

  /** The generation numbered `id` (null: none alive). */
  get(id: number): G | null { return this.list.find(g => g.id === id) ?? null; }

  /** The first generation that `has` holds (null: none). */
  find(has: (g: G) => boolean): G | null { return this.list.find(has) ?? null; }

  /** Give up every generation but those numbered in `keep`, each told to `drop`. Where the latest goes (its version was let go), the next adoption makes it anew. */
  release(keep: number[], drop: (g: G) => void): void {
    this.list = this.list.filter(g => keep.includes(g.id) || (drop(g), false));
    if (!this.get(this.latest)) this.due = true;
  }
}
