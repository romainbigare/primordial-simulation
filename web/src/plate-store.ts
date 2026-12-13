// The plates' slots: which layer of the plate arrays holds which plate, of which version of the world it was drawn of; which is whole;
// which to give up when a new plate needs room. A place has one plate kept (the one the screen shows from) and, while a refresh is drawn,
// one drawn aside, which takes the place of the kept in one call (`swap`). Pure: no GPU, no DOM.
import { keyOf } from './ground-types';
import { type Grid, type PlateAt, type Squares, overlaps, squaresOfPlate } from './plate-grid';

/** What a slot holds: the plate, the version of the world it is drawn of, the frame it was last shown or made in, whether it is whole,
 * whether a change of the ground has made it stale (it shows until drawn again), and whether it is drawn aside (a refresh: it shows only through `aside`, until `swap`). */
export interface Slot { at: PlateAt; version: number; used: number; whole: boolean; stale: boolean; aside: boolean }

/** The one number that names the place of plate `p`. */
export const placeKey = (p: PlateAt): number => keyOf(p.depth, p.x, p.y);

export class PlateStore {
  private readonly slots: (Slot | null)[];
  private readonly index = new Map<number, number>();
  private readonly asideIndex = new Map<number, number>();
  private evictions = 0;
  /** `pinned`: whether a slot may not be given up (a plate shown, a plate whose pyramid is kept, a plate being drawn). A slot drawn aside never is. */
  constructor(count: number, private readonly pinned: (s: Slot) => boolean) { this.slots = new Array<Slot | null>(count).fill(null); }

  /** How many slots the store has. */
  get size(): number { return this.slots.length; }

  /** The slot a slot number names, null where it holds nothing. */
  slot(slot: number): Slot | null { return this.slots[slot] ?? null; }

  /** The slot of the whole plate kept at place `p`, or null. */
  best(p: PlateAt): number | null { return this.whole_(this.index, p); }

  /** The slot of the whole plate drawn aside at place `p`, or null. */
  aside(p: PlateAt): number | null { return this.whole_(this.asideIndex, p); }

  /** Whether the whole plate kept at `p` is not stale (a change of the ground). */
  fresh(p: PlateAt): boolean { const slot = this.best(p); return slot !== null && !this.slots[slot]!.stale; }

  /** A slot to draw the plate `p` of `version` into, at `frame`: an empty one, else the least recently used that is not pinned (and not the
   * whole plate kept at `p`, which keeps showing until the new one is whole); null where all are pinned. Drawn `aside`, the plate does not
   * replace the kept one when whole, and is not given up until it is swapped in or let go (`dropAside`). */
  take(p: PlateAt, version: number, frame: number, aside = false): number | null {
    const shown = this.best(p);
    let best = -1;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (s === null) { best = i; break; }
      if (i !== shown && !s.aside && !this.pinned(s) && (best < 0 || s.used < this.slots[best]!.used)) best = i;
    }
    if (best < 0) return null;
    if (this.slots[best]) { this.free(best); this.evictions++; }
    this.slots[best] = { at: p, version, used: frame, whole: false, stale: false, aside };
    return best;
  }

  /** The slot, drawn for plate `at` of `version`, is whole: it shows from now, and replaces the whole plate kept at its place it was drawn again for; drawn aside, it waits for `swap`.
   * A slot given up or given to another plate since is no more (it was a plate of a refresh let go). */
  whole(slot: number, at: PlateAt, version: number): void {
    const s = this.slots[slot];
    if (!s || s.whole || s.version !== version || placeKey(s.at) !== placeKey(at)) return;
    const index = s.aside ? this.asideIndex : this.index, key = placeKey(s.at), before = index.get(key);
    s.whole = true;
    index.set(key, slot);
    if (before !== undefined && before !== slot) this.slots[before] = null;
  }

  /** The slot is shown at `frame`. */
  touch(slot: number, frame: number): void { this.slots[slot]!.used = frame; }

  /** Every plate drawn aside takes the place of the one kept there, in one call: the screen shows them from the next frame. A plate aside not whole yet is drawn on in place. */
  swap(): void {
    for (const [key, slot] of this.asideIndex) {
      const before = this.index.get(key);
      this.index.set(key, slot);
      if (before !== undefined && before !== slot) this.slots[before] = null;
    }
    this.asideIndex.clear();
    for (const s of this.slots) if (s) s.aside = false;
  }

  /** The slot is given up where its plate is not whole (a plate in hand that is wanted no more). */
  release(slot: number): void { if (this.slots[slot] && !this.slots[slot]!.whole) this.free(slot); }

  /** Give up every plate drawn aside (the refresh is let go). */
  dropAside(): void {
    this.slots.forEach((s, i) => { if (s?.aside) this.free(i); });
    this.asideIndex.clear();
  }

  /** Mark the whole plates, kept and aside, under `under` (squares; null: all) as stale: they show until drawn again (an aside one, once it is kept). */
  stale(g: Grid, under: Squares | null): PlateAt[] {
    const out: PlateAt[] = [];
    for (const s of this.slots) {
      if (!s || !s.whole) continue;
      if (under && !overlaps(squaresOfPlate(g, s.at), under)) continue;
      s.stale = true;
      out.push(s.at);
    }
    return out;
  }

  /** Give up every slot. */
  clear(): void { this.slots.forEach((_, i) => this.free(i)); this.asideIndex.clear(); }

  /** The slots whole, the slots whole and pinned, and the slots given up to make room, all told. */
  counts(): { held: number; pinned: number; evicted: number } {
    const whole = this.slots.filter((s): s is Slot => s !== null && s.whole);
    return { held: whole.length, pinned: whole.filter(this.pinned).length, evicted: this.evictions };
  }

  private whole_(index: Map<number, number>, p: PlateAt): number | null {
    const slot = index.get(placeKey(p)), s = slot === undefined ? null : this.slots[slot];
    return s && s.whole ? slot! : null;
  }

  private free(slot: number): void {
    const s = this.slots[slot];
    if (s) { const index = s.aside ? this.asideIndex : this.index, key = placeKey(s.at); if (index.get(key) === slot) index.delete(key); }
    this.slots[slot] = null;
  }
}
