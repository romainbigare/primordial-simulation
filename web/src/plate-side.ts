// Which layer of a side array (the trees' depth, the water's numbers) belongs to which slot of the plates' colour array. A side array holds
// fewer layers than the colour array: only the plates that have trees or moving water need one. Pure: no GPU, no DOM.

/** A layer taken from a slot used within this many frames of the take is a layer of a plate on the screen: it shows no trees, or no water, from then on. */
const IN_USE_FRAMES = 2;

/** The side layers of a colour array's slots: each slot holds at most one, taken when its plate is drawn and given back when the slot is. */
export class SideMap {
  private readonly layerOf = new Map<number, number>();
  private readonly holder: (number | null)[];
  private readonly used: number[];
  private taken = 0;
  private shown = 0;
  /** `layers` layers in all, of which those below `first` are never given (layer 0 of the trees' array stays blank). */
  constructor(private readonly layers: number, private readonly first = 0) {
    this.holder = new Array<number | null>(layers).fill(null);
    this.used = new Array<number>(layers).fill(0);
  }

  /** The layer slot `slot` holds, or null. */
  of(slot: number): number | null { return this.layerOf.get(slot) ?? null; }

  /** The layer of slot `slot`, at `frame`: the one it holds, else a free one, else that of the slot used least recently (which loses it). */
  take(slot: number, frame: number): number {
    let layer = this.of(slot);
    if (layer === null) {
      layer = this.free();
      const was = this.holder[layer];
      if (was !== null) { this.layerOf.delete(was); this.taken++; if (frame - this.used[layer] <= IN_USE_FRAMES) this.shown++; }
      this.holder[layer] = slot;
      this.layerOf.set(slot, layer);
    }
    this.used[layer] = frame;
    return layer;
  }

  /** Slot `slot` is shown at `frame`. */
  touch(slot: number, frame: number): void {
    const layer = this.of(slot);
    if (layer !== null) this.used[layer] = frame;
  }

  /** Slot `slot` gives its layer back. */
  release(slot: number): void {
    const layer = this.of(slot);
    if (layer === null) return;
    this.layerOf.delete(slot);
    this.holder[layer] = null;
  }

  /** Every slot gives its layer back. */
  clear(): void { this.layerOf.clear(); this.holder.fill(null); }

  /** How many layers slots hold. */
  get held(): number { return this.layerOf.size; }

  /** How many layers were taken from a slot that still held them. */
  get stolen(): number { return this.taken; }

  /** How many of those layers were of a slot used within `IN_USE_FRAMES` frames (a plate shown without its trees or its water). */
  get stolenInUse(): number { return this.shown; }

  /** A layer nobody holds, else the one least recently used. */
  private free(): number {
    let best = this.first;
    for (let i = this.first; i < this.layers; i++) {
      if (this.holder[i] === null) return i;
      if (this.used[i] < this.used[best]) best = i;
    }
    return best;
  }
}
