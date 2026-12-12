// The set of the herds of the live map, for what the page marks about them (it also holds the Animals panel's switches): the herds themselves (herd-places.ts), which the signs (signs.ts: badges
// and rings, drawn by the card) are laid out from and the Animals panel's Find flies to. A kind chosen in
// the Animals panel (animals-panel.ts) stands out: its signs take its colour and pulse, and the others fade.
// The herds are first those of the takers alone (herd-places.ts `coarseHerds`: a seeded dry point of each cell), so a sign shows as soon as a
// frame of takers is here; once the walk's timetable is made over the ground, the herds are placed on it, a square at a time as tasks of the
// schedule while the view rests (`place`), and the signs move to them. While play is fast the herds stay those of the takers alone: their
// points never move from one frame of the world to the next, and the treks set out from them and come to them (treks.ts).
import { between } from './between';
import { World } from './data';
import { TakerCell, Takers, readTakers } from './herds';
import { GroundPoint, GroundTiles } from './ground';
import { CellFold, Herd, bodiesOf, cellsOfSquares, coarseHerds, herdAt, marksOfSquare } from './herd-places';
import { MOVE_REST_MS } from './map-policy';
import { Priority, schedule } from './schedule';
import type { Signs } from './signs';
import type { Timetable } from './walk/walk-timetable';
import type { Lines } from './lines';

/** Herds are placed again at most this often as tiles of the ground come, ms (a tile at a time is made). */
const RETILE_MS = 400;
/** Herds are placed a square at a time, this many ms of a slice at most (the rest waits for the next frame). */
const PLACE_BUDGET_MS = 3;
/** The herds of the live map, from the takers it is given (`set`). */
export class HerdSet {
  constructor(private signs: Signs, private lines: Lines) {}

  /** Whether play is fast (animal-view.ts): the herds shown are then those of the takers alone. */
  fast: () => boolean = () => false;
  /** Whether the herds shown were chosen for fast play. */
  private shownFast = false;
  /** The herds now (herd-places.ts), and the world they are of. */
  herds: Herd[] = [];
  world: World | null = null;
  private source: Uint8Array | null = null;
  /** The herds of the takers alone, and the herds placed on the groups (the squares' ground read) of the frame before the one now. */
  private coarse: Herd[] = [];
  private fine: Herd[] = [];
  /** The ground's tiles the herds were placed by, and the version of the tiles' liquid then
   * (ground.ts `liquidVersion`), and when it was looked at last (ms). */
  private ground: GroundTiles | null = null;
  /** The squares that hold standing liquid (a byte each; none: all dry), as the page knows them now. */
  private wet: Uint8Array | null = null;
  private liquidSeen = -1;
  private retiledAt = 0;
  /** The timetable of the groups now (creatures.ts `walk`: the one the animals are drawn from, so a sign sits on them), at the real time asked. */
  walk: (nowS: number) => Timetable | null = () => null;
  /** The timetable the herds were placed on and how many times its squares' groups had been made on their ground by then
   * (`Timetable.rebuilt`). */
  private placed: { table: Timetable | null; rebuilt: number } = { table: null, rebuilt: 0 };
  /** The number of the cell of each square (herd-places.ts `cellsOfSquares`), of the takers now. */
  private cellAt: Int32Array = new Int32Array(0);
  /** The placing under way: the timetable, the next square (in rows) to place, the herds of groups so far and the herds of no group folded by cell; whether another is asked for once it is done;
   * and the timer of its next slice. */
  private placing: { table: Timetable; next: number; out: Herd[]; folded: CellFold } | null = null;
  private again = false;
  private task = 0;
  private after: Takers = { cells: [], flows: [], kills: [] };

  /** Whether signs are drawn. */
  get badges(): boolean { return this.signs.badges; }
  set badges(on: boolean) { this.signs.badges = on; }
  /** Whether the lines (the treks and the paths, always white) are drawn. */
  get trails(): boolean { return this.lines.visible; }
  set trails(on: boolean) { this.lines.visible = on; }
  /** The animal chosen in the Animals panel (its number in the baked order; -1 none). */
  get chosen(): number { return this.signs.chosen; }
  set chosen(k: number) { this.signs.chosen = k; }

  /** The takers `takers` of world `w` (the same buffer while they did not change), the tiles of its ground `ground` (what the groups walk
   * over, walk-nav.ts; none: open ground) and its squares that hold standing liquid `wet` (a byte each; none: all dry), or no world (no
   * live map shown). Answers the cells' takers when they are new, else null. */
  set(w: World | null, takers: Uint8Array | null, ground: GroundTiles | null, wet: Uint8Array | null): TakerCell[] | null {
    if (!w || !takers) {
      this.world = null; this.source = null; this.herds = []; this.coarse = []; this.fine = []; this.stop(); this.after = { cells: [], flows: [], kills: [] }; this.ground = null; this.wet = null;
      this.signs.clear();
      return null;
    }
    if (w !== this.world) { this.world = w; this.source = null; this.fine = []; this.stop(); this.after = { cells: [], flows: [], kills: [] }; }
    this.ground = ground; this.wet = wet;
    if (takers === this.source) return null;
    this.after = readTakers(takers);
    this.source = takers;
    this.cellAt = cellsOfSquares(this.after.cells, w.meta.w, w.meta.h);
    this.coarse = coarseHerds(this.after.cells, wet, w.meta.w, w.meta.cell_m);
    this.shownFast = this.fast();
    if (this.shownFast || !this.fine.length) this.show(this.coarse);
    if (!this.shownFast) this.place();
    return this.after.cells;
  }

  /** The herds now are `herds`: the signs are laid out from them. */
  private show(herds: Herd[]): void {
    this.herds = herds;
    this.signs.setHerds(herds, this.world!.meta.cell_m, d => this.at(d));
  }

  /** Let go of the placing under way. */
  private stop(): void { this.placing = null; this.again = false; schedule.cancel(this.task); this.task = 0; }

  /** Place the herds anew on the takers now (and the frame before them, as the GPU holds them), the tiles and levels they are judged dry by as of
   * now; slices of a few ms place them, a few squares at a time, once the view rests. The herds shown stay until the new ones are placed; a
   * frame that comes while they are placed asks for another when they are. */
  private place(): void {
    if (this.placing) { this.again = true; return; }
    const table = this.walk(between.live().ms / 1000);
    this.liquidSeen = this.ground?.liquidVersion ?? 0;
    this.placed = { table, rebuilt: table?.rebuilt ?? 0 };
    if (!table) return;
    this.placing = { table, next: 0, out: [], folded: new CellFold() };
    this.task = schedule.after(0, this.step);
  }

  /** One slice of the placing: when the view rests, the next squares within `PLACE_BUDGET_MS`; the herds shown are the new ones once all are placed. */
  private step = (): void => {
    this.task = 0;
    const p = this.placing, w = this.world;
    if (!p || !w) return;
    if (!this.signs.resting()) { this.task = schedule.after(MOVE_REST_MS, this.step); return; }
    const m = w.meta, until = performance.now() + PLACE_BUDGET_MS, ground = this.ground;
    const at = (x: number, y: number): GroundPoint | null => ground?.groundAt(x, y) ?? null;
    while (p.next < m.w * m.h && performance.now() < until) {
      for (const d of marksOfSquare(p.table, p.next % m.w, Math.floor(p.next / m.w), at, (this.wet?.[p.next] ?? 0) > 0)) {
        if (d.group) p.out.push(d); else p.folded.add(d, this.cellAt[d.sy * m.w + d.sx]);
      }
      p.next++;
    }
    if (p.next < m.w * m.h) { this.task = schedule.next(this.step, Priority.timer); return; }
    this.fine = [...p.out, ...p.folded.herds()].filter(d => d.members > 0);
    this.placing = null;
    this.show(this.fine.length && !this.shownFast ? this.fine : this.coarse);
    if (this.again) { this.again = false; this.place(); }
  };

  /** Look whether play became fast or left it (the herds of the takers alone are shown, or the herds are placed), and at real time whether the
   * timetable was made anew, or more of its squares' groups on their ground, or the ground's liquid changed (at most once in `RETILE_MS` ms):
   * the herds are placed anew. Asked at each frame of the live layer: it only compares numbers. */
  check(): void {
    if (!this.world || !this.source) return;
    const fast = this.fast();
    if (fast !== this.shownFast) {
      this.shownFast = fast;
      if (fast) this.show(this.coarse); else this.place();
      return;
    }
    if (fast) return;
    const table = this.walk(between.live().ms / 1000);
    if (table && (table !== this.placed.table || table.rebuilt !== this.placed.rebuilt)) { this.place(); return; }
    const now = performance.now(), ground = this.ground;
    if (ground && ground.liquidVersion !== this.liquidSeen && now - this.retiledAt >= RETILE_MS) { this.retiledAt = now; this.place(); }
  }

  /** Where herd `d`'s bodies are now, m from the map's corner, and whether that is final (herd-places.ts `bodiesOf`): a tap on its sign and the
   * Animals panel's Find fly there. */
  bodiesOf(d: Herd): { at: [number, number]; made: boolean } {
    const w = this.world, ms = between.live().ms, table = w ? this.walk(ms / 1000) : null;
    if (!w || !table) return { at: this.at(d), made: false };
    return bodiesOf(table, d, d.group ? [[d.sx, d.sy]] : this.squaresAround(d), ms, w.meta.cell_m);
  }

  /** The squares of the cell of the takers that holds square (`d.sx`, `d.sy`): where the members of a herd of no group (one point of the cell) stand. */
  private squaresAround(d: Herd): [number, number][] {
    const c = this.after.cells.find(k => d.sx >= Math.round(k.west) && d.sx < Math.round(k.east) && d.sy >= Math.round(k.north) && d.sy < Math.round(k.south));
    if (!c) return [[d.sx, d.sy]];
    const [west, north] = [Math.round(c.west), Math.round(c.north)], across = Math.round(c.east) - west, out: [number, number][] = [];
    for (let j = 0; j < across * (Math.round(c.south) - north); j++) out.push([west + (j % across), north + Math.floor(j / across)]);
    return out;
  }

  /** Where herd `d`'s middle stands now, m from the map's corner (the page's real clock, as the animals are drawn by). */
  at(d: Herd): [number, number] { return herdAt(d, between.live().ms, this.world?.meta.cell_m ?? 0); }
}
