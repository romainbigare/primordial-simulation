// The plates' slots: which layer of the plate arrays holds which plate, of which version of the world it was drawn of; which is whole;
// which to give up when a new plate needs room (the one of most rank). A place has one plate kept (the one the screen shows from) and, while a refresh is drawn,
// one drawn aside, which takes the place of the kept in one call (`swap`). Pure: no GPU, no DOM.
import { keyOf } from './ground-types';
import type { Blow } from './blow-book';
import { type Grid, type PlateAt, type Squares, groundRect, overlaps } from './plate-grid';

/** What a slot holds: the plate, the version of the world it is drawn of, whether it is whole,
 * the marks of blows it was begun with (`marks`, mark-seen.ts), whether a change of the ground has made it stale (it shows until drawn again), and whether it is drawn aside (a refresh: it shows only through `aside`, until `swap`). */
export interface Slot { ground?: readonly PlateAt[]; marks?: readonly Blow[]; at: PlateAt; version: number; whole: boolean; stale: boolean; aside: boolean }

/** The one number that names the place of plate `p`. */
export const placeKey = (p: PlateAt): number => keyOf(p.depth, p.x, p.y);

export class PlateStore {
  private readonly slots: (Slot | null)[];
  private readonly index = new Map<number, number>();
  private readonly asideIndex = new Map<number, number>();
  private evictions = 0;
  /** Changes whenever best() can name a different slot. Incomplete and aside plates do not affect focus. */
  revision = 0;
  constructor(count: number) { this.slots = new Array<Slot | null>(count).fill(null); }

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

  /** A slot to draw the plate `p` of `version` into: an empty one, else that of the whole plate of most rank (`rankOf`, the rank the caller gives),
   * if its rank is not less than the rank of `p` (and not the whole plate at `p`, kept or aside, which keeps showing until the new one is whole); null where there is none. A plate with a whole plate of its version below it (a child) is never given up, nor is the parent of `p`:
   * plates go leaves first, so a plate held has its parent held (but for a version just swapped in, which holds only what its screen reads). A plate in hand (not whole) is never given up, nor are
   * the plates `spare` names (the plates a version pending is to hold and the plates the screen reads for it). Drawn `aside`, the plate does not replace the kept one when whole, and takes its place when it is swapped in or is let go (`dropAside`). */
  take(p: PlateAt, version: number, rankOf: (p: PlateAt) => number, aside = false, spare?: (p: PlateAt) => boolean): number | null {
    const shown = this.best(p), beside = this.aside(p), own = rankOf(p), above = placeKey({ depth: p.depth - 1, x: p.x >> 1, y: p.y >> 1 });
    let best = -1, most = own;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (s === null) { best = i; break; }
      if (!s.whole || i === shown || i === beside || spare?.(s.at) || this.hasChild(s) || placeKey(s.at) === above) continue;
      const far = rankOf(s.at);
      if (far >= own && (best < 0 || far > most)) { best = i; most = far; }
    }
    if (best < 0) return null;
    if (this.slots[best]) { this.free(best); this.evictions++; }
    this.slots[best] = { at: p, version, whole: false, stale: false, aside };
    return best;
  }

  /** The slot, drawn for plate `at` of `version`, is whole: it shows from now, and replaces the whole plate kept at its place it was drawn again for; drawn aside, it waits for `swap`.
   * A slot given up or given to another plate since is no more (it was a plate of a refresh let go). */
  whole(slot: number, at: PlateAt, version: number): void {
    const s = this.slots[slot];
    if (!s || s.whole || s.version !== version || placeKey(s.at) !== placeKey(at)) return;
    const index = s.aside ? this.asideIndex : this.index, key = placeKey(s.at), before = index.get(key);
    if (!s.aside) this.revision++;
    s.whole = true;
    index.set(key, slot);
    if (before !== undefined && before !== slot) this.slots[before] = null;
  }

  /** Every plate drawn aside takes the place of the one kept there, in one call: the screen shows them from the next frame. A plate aside not whole yet is drawn on in place. */
  swap(): void {
    if (this.asideIndex.size) this.revision++;
    for (const [key, slot] of this.asideIndex) {
      const before = this.index.get(key);
      this.index.set(key, slot);
      if (before !== undefined && before !== slot) this.slots[before] = null;
    }
    this.asideIndex.clear();
    for (const s of this.slots) if (s) s.aside = false;
  }

  /** Give up the whole plates kept (not aside) that `behind` names: plates of a version the screen no longer shows, once the version pending is shown. */
  retire(behind: (s: Slot) => boolean): void { this.slots.forEach((s, i) => { if (s?.whole && !s.aside && behind(s)) this.free(i); }); }

  /** Mark the whole plates kept that `behind` names as stale: they show on till drawn anew (a version of places was shown, and waited only for the plates the screen read). */
  outdate(behind: (s: Slot) => boolean): void { for (const s of this.slots) if (s?.whole && !s.aside && behind(s)) s.stale = true; }

  /** The slot is given up where its plate is not whole (a plate in hand that is wanted no more). */
  release(slot: number): void { if (this.slots[slot] && !this.slots[slot]!.whole) this.free(slot); }

  /** Give up every plate drawn aside (the refresh is let go). */
  dropAside(): void {
    this.slots.forEach((s, i) => { if (s?.aside) this.free(i); });
    this.asideIndex.clear();
  }

  /** Mark the whole plates, kept and aside, whose ground reads overlap `under` (squares; null: all) as stale: they show until drawn again (an aside one, once it is kept). */
  stale(g: Grid, under: Squares | null): PlateAt[] {
    const out: PlateAt[] = [];
    for (const s of this.slots) {
      if (!s || !s.whole) continue;
      if (under && !overlaps(groundRect(g, s.at), under)) continue;
      s.stale = true;
      out.push(s.at);
    }
    return out;
  }

  /** A terrain rebuild can also cross a slice or an outstanding fence. Mark those
   * slots before they are published, without invalidating unrelated zoom levels. */
  staleGround(affected: (tile: PlateAt) => boolean): void {
    for (const s of this.slots) if (s?.ground?.some(affected)) s.stale = true;
  }

  /** Give up every slot. */
  clear(): void { this.slots.forEach((_, i) => this.free(i)); this.asideIndex.clear(); }

  /** The slots whole and the slots given up to make room, all told. */
  counts(): { held: number; evicted: number } {
    return { held: this.slots.filter(s => s !== null && s.whole).length, evicted: this.evictions };
  }

  /** Whether a whole plate of the slot's version (kept, or aside) lies below it, in one of its four children's places. */
  private hasChild(s: Slot): boolean {
    const index = s.aside ? this.asideIndex : this.index;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) if (index.has(placeKey({ depth: s.at.depth + 1, x: s.at.x * 2 + dx, y: s.at.y * 2 + dy }))) return true;
    return false;
  }

  private whole_(index: Map<number, number>, p: PlateAt): number | null {
    const slot = index.get(placeKey(p)), s = slot === undefined ? null : this.slots[slot];
    return s && s.whole ? slot! : null;
  }

  private free(slot: number): void {
    const s = this.slots[slot];
    if (s?.whole && !s.aside) this.revision++;
    if (s) { const index = s.aside ? this.asideIndex : this.index, key = placeKey(s.at); if (index.get(key) === slot) index.delete(key); }
    this.slots[slot] = null;
  }
}
