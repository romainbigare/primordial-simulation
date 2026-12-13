// The plates' slots: which layer of the plate arrays holds which plate, of which version of the world and drawn with
// which assets; which is whole; which to give up when a new plate needs room. Pure: no GPU, no DOM.
import { keyOf } from './ground-types';
import { type Grid, type PlateAt, type Squares, overlaps, squaresOfPlate } from './plate-grid';

/** What a slot holds: the plate, the version of the world it is drawn from, the assets it is drawn with (`STALE_ASSETS`:
 * none now alive), the frame it was last shown or made in, and whether it is whole. */
export interface Slot { at: PlateAt; version: number; assets: number; used: number; whole: boolean }
/** The assets of a slot a change has made stale: no number of assets alive is this. */
export const STALE_ASSETS = -1;
/** What a version takes of a plate's number: the plate's key is below it (`keyOf` of the deepest depth), so one number names
 * a plate of a version. */
const VERSION_KEY = 2 ** 30;

/** The one number that names the plate `p` of `version`. */
export const placeKey = (p: PlateAt, version: number): number => version * VERSION_KEY + keyOf(p.depth, p.x, p.y);

export class PlateStore {
  private readonly slots: (Slot | null)[];
  private readonly index = new Map<number, number>();
  private evictions = 0;
  /** `pinned`: whether a slot may not be given up (a plate shown, a plate whose pyramid is kept, a plate being drawn). */
  constructor(count: number, private readonly pinned: (s: Slot) => boolean) { this.slots = new Array<Slot | null>(count).fill(null); }


  /** How many slots the store has. */
  get size(): number { return this.slots.length; }

  /** The slot a slot number names, null where it holds nothing. */
  slot(slot: number): Slot | null { return this.slots[slot] ?? null; }

  /** The slot of a whole plate `p` of `version` (or of a later version it was carried to: `carry`), or null. */
  best(p: PlateAt, version: number): number | null {
    const slot = this.index.get(placeKey(p, version)), s = slot === undefined ? null : this.slots[slot];
    return s && s.whole && s.version >= version && s.at.depth === p.depth && s.at.x === p.x && s.at.y === p.y ? slot! : null;
  }

  /** Whether the whole plate `p` of `version` is drawn with `assets` (and not made stale). */
  fresh(p: PlateAt, version: number, assets: number): boolean { const slot = this.best(p, version); return slot !== null && this.slots[slot]!.assets === assets; }

  /** A slot to draw the plate `p` of `version` with `assets` into, at `frame`: an empty one, else the least recently used that
   * is not pinned (and not the whole plate this one replaces, which keeps showing until the new one is whole); null where all are
   * pinned. */
  take(p: PlateAt, version: number, assets: number, frame: number): number | null {
    const shown = this.best(p, version);
    let best = -1;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (s === null) { best = i; break; }
      if (i !== shown && !this.pinned(s) && (best < 0 || s.used < this.slots[best]!.used)) best = i;
    }
    if (best < 0) return null;
    if (this.slots[best]) { this.free(best); this.evictions++; }
    this.slots[best] = { at: p, version, assets, used: frame, whole: false };
    return best;
  }

  /** The slot is whole: it shows from now, and replaces the whole plate of its place and version it was drawn again for. */
  whole(slot: number): void {
    const s = this.slots[slot]!, key = placeKey(s.at, s.version), before = this.index.get(key);
    s.whole = true;
    this.index.set(key, slot);
    if (before !== undefined && before !== slot) this.slots[before] = null;
  }

  /** The slot is shown at `frame`. */
  touch(slot: number, frame: number): void { this.slots[slot]!.used = frame; }

  /** The whole plates of version `from` that lie outside `under` (squares) are the same plates of version `to`, which is begun
   * for the squares `under` alone: they are not drawn again, and they stay for `from` as long as it lives. */
  carry(g: Grid, under: Squares, from: number, to: number): void {
    this.slots.forEach((s, slot) => {
      if (!s || !s.whole || s.version !== from || overlaps(squaresOfPlate(g, s.at), under)) return;
      s.version = to;
      this.index.set(placeKey(s.at, to), slot);
    });
  }

  /** Mark the whole plates under `under` (squares; null: all) as drawn with assets that are gone: they show until drawn again. */
  stale(g: Grid, under: Squares | null): PlateAt[] {
    const out: PlateAt[] = [];
    for (const s of this.slots) {
      if (!s || !s.whole) continue;
      if (under && !overlaps(squaresOfPlate(g, s.at), under)) continue;
      s.assets = STALE_ASSETS;
      out.push(s.at);
    }
    return out;
  }

  /** Mark every slot `outgrown` says the assets of are too small as stale, the plate in hand too: it is drawn with the assets it took, so it comes whole stale and is drawn again. */
  outgrow(outgrown: (s: Slot) => boolean): void {
    for (const s of this.slots) if (s && outgrown(s)) s.assets = STALE_ASSETS;
  }

  /** Give up every slot of a version before `before`. */
  retire(before: number): void {
    this.slots.forEach((s, i) => { if (s && s.version < before) this.free(i); });
    for (const key of this.index.keys()) if (key < before * VERSION_KEY) this.index.delete(key);
  }

  /** Give up every slot. */
  clear(): void { this.slots.forEach((_, i) => this.free(i)); }

  /** The slots whole, the slots whole and pinned, and the slots given up to make room, all told. */
  counts(): { held: number; pinned: number; evicted: number } {
    const whole = this.slots.filter((s): s is Slot => s !== null && s.whole);
    return { held: whole.length, pinned: whole.filter(this.pinned).length, evicted: this.evictions };
  }

  private free(slot: number): void {
    const s = this.slots[slot];
    if (s && this.index.get(placeKey(s.at, s.version)) === slot) this.index.delete(placeKey(s.at, s.version));
    this.slots[slot] = null;
  }
}
