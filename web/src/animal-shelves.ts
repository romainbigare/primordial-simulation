// Where the animals' cells lie in their array (animal-store.ts): rectangles shelved in the layers of one array of a fixed size, each placed in a shelf of its
// height, the next to the last, and given back when its pack leaves. A pack is a list of rectangles placed together (`Book.add`); when the array has no room
// the least used packs that are not kept leave first (`Book`). Pure: no GPU, no files.

/** The multiple of texels a rectangle's size and corner are (so the mip levels of two steps keep a cell's texels in its own). */
export const ALIGN = 4;
/** The multiple of texels a shelf's height is (so cells of about one height share a shelf). */
const SHELF_STEP = 4;
/** A rectangle shares a shelf that is higher than it by this much at most, texels, or this share of the rectangle's height. */
const SLACK_PX = 32, SLACK_SHARE = 0.25;

/** The place of a rectangle: its layer and its corner there, texels. */
export interface Place { layer: number; x: number; y: number }
/** The size of a rectangle, texels (a cell's box and the clear texels about it). */
export type Size = [number, number];

/** A row of a layer: from `y`, `h` high, the free stretches along it (`spans`, [from, to) in texels, in order) and how many rectangles lie in it. */
interface Shelf { y: number; h: number; spans: [number, number][]; used: number }

/** The layers of rectangles: `layers` of `side` x `side` texels. */
export class Shelves {
  private rows: Shelf[][];
  constructor(readonly layers: number, readonly side: number) { this.rows = Array.from({ length: layers }, () => []); }

  /** A place for a rectangle `w` x `h` (none: no room), taken. */
  alloc([w, h]: Size): Place | null {
    const fits = (s: Shelf) => s.h >= h && s.h - h <= Math.max(SLACK_PX, SLACK_SHARE * h);
    let best: { l: number; s: Shelf; span: number } | null = null;
    for (let l = 0; l < this.layers; l++) {
      for (const s of this.rows[l]) {
        const span = s.spans.findIndex(([a, b]) => b - a >= w);
        if (span >= 0 && fits(s) && (!best || s.h < best.s.h)) best = { l, s, span };
      }
    }
    if (best) return this.take(best.l, best.s, best.span, w);
    // An empty shelf that is higher than the rectangle is cut to its height.
    for (let l = 0; l < this.layers; l++) {
      const at = this.rows[l].findIndex(s => s.used === 0 && s.h >= h);
      if (at < 0) continue;
      const s = this.rows[l][at], keep = Math.ceil(h / SHELF_STEP) * SHELF_STEP;
      if (s.h - keep >= SHELF_STEP) {
        this.rows[l].splice(at + 1, 0, { y: s.y + keep, h: s.h - keep, spans: [[0, this.side]], used: 0 });
        s.h = keep;
      }
      return this.take(l, s, 0, w);
    }
    // A new shelf at the bottom of the first layer that has the height left.
    const height = Math.ceil(h / SHELF_STEP) * SHELF_STEP;
    for (let l = 0; l < this.layers; l++) {
      const last = this.rows[l].at(-1), y = last ? last.y + last.h : 0;
      if (y + height > this.side || w > this.side) continue;
      const s: Shelf = { y, h: height, spans: [[0, this.side]], used: 0 };
      this.rows[l].push(s);
      return this.take(l, s, 0, w);
    }
    return null;
  }

  private take(layer: number, s: Shelf, span: number, w: number): Place {
    const x = s.spans[span][0];
    s.spans[span][0] += w;
    if (s.spans[span][0] >= s.spans[span][1]) s.spans.splice(span, 1);
    s.used++;
    return { layer, x, y: s.y };
  }

  /** Give back the rectangle `w` wide that `alloc` placed at `p`. */
  free(p: Place, w: number): void {
    const row = this.rows[p.layer], at = row.findIndex(s => s.y === p.y);
    const s = row[at];
    s.used--;
    s.spans.push([p.x, p.x + w]);
    s.spans.sort((a, b) => a[0] - b[0]);
    const merged: [number, number][] = [];
    for (const span of s.spans) {
      const last = merged.at(-1);
      if (last && last[1] >= span[0]) last[1] = Math.max(last[1], span[1]); else merged.push([span[0], span[1]]);
    }
    s.spans = merged;
    if (s.used > 0) return;
    // An empty shelf joins the empty ones beside it, and the last shelf, if empty, gives its rows back to the layer.
    s.spans = [[0, this.side]];
    let i = at;
    if (i + 1 < row.length && row[i + 1].used === 0) { s.h += row[i + 1].h; row.splice(i + 1, 1); }
    if (i > 0 && row[i - 1].used === 0) { row[i - 1].h += s.h; row.splice(i, 1); i--; }
    if (i === row.length - 1 && row[i].used === 0) row.pop();
  }
}

/** A pack of rectangles that lies in the array: where each is, how large, and when it was last drawn from (`Book.touch`). */
export interface Laid { key: string; group: string | null; places: Place[]; sizes: Size[]; stamp: number }

/** The packs in the array, and the room they take. */
export class Book {
  readonly packs = new Map<string, Laid>();
  readonly shelves: Shelves;
  constructor(layers: number, side: number) { this.shelves = new Shelves(layers, side); }

  /** Place the rectangles `sizes` as pack `key`, last used at `stamp`; `group` names the kind it is a size of (null: none). Where the array has no room, the packs not `kept` leave, the
   * least used first, except the last pack of a group (the bigger sizes of a kind leave before its smallest), until it has:
   * they are named in `evicted` (in the order they left). No `places` (nothing laid): even with every pack that may leave gone there is no room; the packs that left on
   * the way are named in `evicted` all the same, since they are out of the array. */
  add(key: string, group: string | null, sizes: Size[], stamp: number, kept: (key: string) => boolean): { places: Place[] | null; evicted: string[] } {
    const evicted: string[] = [];
    for (;;) {
      const places: Place[] = [];
      for (const size of sizes) {
        const p = this.shelves.alloc(size);
        if (!p) break;
        places.push(p);
      }
      if (places.length === sizes.length) { this.packs.set(key, { key, group, places, sizes, stamp }); return { places, evicted }; }
      places.forEach((p, i) => this.shelves.free(p, sizes[i][0]));
      const out = [...this.packs.values()].filter(l => !kept(l.key) && !(l.group !== null && this.groupSize(l.group) === 1)).sort((a, b) => a.stamp - b.stamp)[0];
      if (!out) return { places: null, evicted };
      this.remove(out.key);
      evicted.push(out.key);
    }
  }

  /** How many packs of group `group` are in the array. */
  private groupSize(group: string): number { return [...this.packs.values()].filter(l => l.group === group).length; }

  /** Pack `key` was drawn from at `stamp`. */
  touch(key: string, stamp: number): void {
    const l = this.packs.get(key);
    if (l) l.stamp = stamp;
  }

  /** Pack `key` leaves. */
  remove(key: string): void {
    const l = this.packs.get(key);
    if (!l) return;
    l.places.forEach((p, i) => this.shelves.free(p, l.sizes[i][0]));
    this.packs.delete(key);
  }

  /** The texels the packs in the array take (their rectangles). */
  used(): number { return [...this.packs.values()].reduce((n, l) => n + l.sizes.reduce((m, [w, h]) => m + w * h, 0), 0); }
}
