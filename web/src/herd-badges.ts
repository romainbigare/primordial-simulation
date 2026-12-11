// The herds of the live map, for what the page marks about them: the herds themselves (herd-places.ts), which the signs (signs.ts: badges
// and rings, drawn by the card) are laid out from and the Animals panel's Find flies to, and the trails drawn by hand over the map (the map's 2D
// canvas, map.ts `overlay`): where a herd's range shows (herd-places.ts `herdAt`), the path its middle took over the last seconds of the page's
// real time, fading with age. While play is a time-lapse (timelapse.ts) no trail is drawn and no herd is placed on the ground. A kind chosen in
// the Animals panel (animals-panel.ts) stands out: its signs take its colour and pulse, and the others fade.
// The herds are first those of the takers alone (herd-places.ts `coarseHerds`: a seeded dry point of each cell), so a sign shows as soon as a
// frame of takers is here; once the walk's timetable is made over the ground, the herds are placed on it, a square at a time as tasks of the
// schedule while the view rests (`place`), and the signs move to them.
import { between } from './between';
import { World } from './data';
import { TakerCell, Takers, readTakers } from './herds';
import { GroundPoint, GroundTiles } from './ground';
import { Herd, coarseHerds, herdAt, marksOfSquare } from './herd-places';
import { colourOf } from './herd-colours';
import { MOVE_REST_MS } from './map-policy';
import { Priority, schedule } from './schedule';
import type { Signs } from './signs';
import type { Timetable } from './walk/walk-timetable';
import type { TrailBook } from './trail-book';
import type { Lapse } from './timelapse';

/** Herds are placed again at most this often as tiles of the ground come, ms (a tile at a time is made). */
const RETILE_MS = 400;
/** Herds are placed a square at a time, this many ms of a slice at most (the rest waits for the next frame). */
const PLACE_BUDGET_MS = 3;
/** A trail is drawn where a herd's range reaches this many css px, its points this far apart in real seconds, going back this many seconds for each month the player chose, and its dots this
 * wide, css px. */
const TRAIL_FROM_PX = 6, TRAIL_STEP_S = 5, TRAIL_S_A_MONTH = 100, TRAIL_DOT_PX = 1.6;
/** The share of its opacity a trail of a kind not chosen keeps. */
const UNCHOSEN_ALPHA = 0.3;
/** A trail drawn off the screen by up to this many css px still shows its edge. */
const MARGIN_PX = 40;

/** The herds of the live map, and the trails drawn over it (`draw`), from the takers it is given (`set`). */
export class HerdMarks {
  constructor(private trailBook: TrailBook, private lapse: Lapse, private signs: Signs) {}

  /** Whether trails are drawn, and over how many months. */
  trails = false;
  months = 3;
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
  /** The placing under way: the timetable, the next square (in rows) to place, the herds so far; whether another is asked for once it is done;
   * and the timer of its next slice. */
  private placing: { table: Timetable; next: number; out: Herd[] } | null = null;
  private again = false;
  private task = 0;
  private after: Takers = { cells: [], flows: [], kills: [] };

  /** Whether signs are drawn. */
  get badges(): boolean { return this.signs.badges; }
  set badges(on: boolean) { this.signs.badges = on; }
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
    this.coarse = coarseHerds(this.after.cells, wet, w.meta.w, w.meta.cell_m);
    if (!this.fine.length) this.show(this.coarse);
    if (!this.lapse.wants) this.place();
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
    this.placing = { table, next: 0, out: [] };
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
      for (const d of marksOfSquare(p.table, p.next % m.w, Math.floor(p.next / m.w), at, (this.wet?.[p.next] ?? 0) > 0)) p.out.push(d);
      p.next++;
    }
    if (p.next < m.w * m.h) { this.task = schedule.next(this.step, Priority.timer); return; }
    this.fine = p.out.filter(d => d.members > 0);
    this.placing = null;
    this.show(this.fine.length ? this.fine : this.coarse);
    if (this.again) { this.again = false; this.place(); }
  };

  /** Look whether the timetable was made anew, or more of its squares' groups on their ground, or the ground's liquid changed (at most once in
   * `RETILE_MS` ms): the herds are placed anew. Asked at each frame of the live layer: it only compares numbers. */
  check(): void {
    if (!this.world || this.lapse.wants || !this.source) return;
    const table = this.walk(between.live().ms / 1000);
    if (table && (table !== this.placed.table || table.rebuilt !== this.placed.rebuilt)) { this.place(); return; }
    const now = performance.now(), ground = this.ground;
    if (ground && ground.liquidVersion !== this.liquidSeen && now - this.retiledAt >= RETILE_MS) { this.retiledAt = now; this.place(); }
  }

  /** Where herd `d`'s middle stands now, m from the map's corner (the page's real clock, as the animals are drawn by). */
  at(d: Herd): [number, number] { return herdAt(d, between.live().ms, this.world?.meta.cell_m ?? 0); }

  /** Draw the trails on `ctx` (css px) over a map whose corner is at (ox, oy) and whose square takes `s` css px, in a view
   * `W` x `H` css px; true while they move, so the map draws again at the next frame. */
  draw(ctx: CanvasRenderingContext2D, ox: number, oy: number, s: number, W: number, H: number): boolean {
    const w = this.world;
    if (!w || !this.trails || this.lapse.wants || !this.herds.length) return false;
    const cellM = w.meta.cell_m, mpp = cellM / s, ms = between.live().ms;
    const toScreen = (p: [number, number]) => [ox + (p[0] / cellM) * s, oy + (p[1] / cellM) * s];
    const seen = (x: number, y: number, reach: number) => x >= -reach && y >= -reach && x <= W + reach && y <= H + reach;
    const lining = this.trailBook.draw(ctx, ox, oy, s, cellM, W, H, colourOf);
    for (const d of this.herds) {
      if (!d.group || d.ways.range / mpp < TRAIL_FROM_PX) continue;
      const [x, y] = toScreen([d.sx * cellM + d.home[0], d.sy * cellM + d.home[1]]);
      if (seen(x, y, d.ways.range / mpp + MARGIN_PX)) this.trail(ctx, d, ms, toScreen);
    }
    return lining;
  }

  /** The trail of herd `d`: its middle over the last seconds of real time to `ms` (`months` of them, each a `TRAIL_S_A_MONTH`), dots fading with age. */
  private trail(ctx: CanvasRenderingContext2D, d: Herd, ms: number, toScreen: (p: [number, number]) => number[]): void {
    const n = Math.ceil((this.months * TRAIL_S_A_MONTH) / TRAIL_STEP_S), fade = this.chosen < 0 || this.chosen === d.animal ? 1 : UNCHOSEN_ALPHA;
    ctx.fillStyle = colourOf(d.animal);
    for (let k = n; k >= 1; k--) {
      const [x, y] = toScreen(herdAt(d, ms - k * TRAIL_STEP_S * 1000, this.world!.meta.cell_m));
      ctx.globalAlpha = 0.85 * (1 - k / (n + 1)) * fade;
      ctx.beginPath(); ctx.arc(x, y, TRAIL_DOT_PX, 0, 2 * Math.PI); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}
