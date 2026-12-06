// The animals of the live map (handover 10.4): the takers of each square as the core's frames bring them (herds.ts), drawn by
// the GPU over the map at every frame (web/shaders/lib/herd_marks.wgsl, drawn by animals.wgsl): far away not at all, then
// single animals, sprites of real animals (web/textures/bake/animals.cjs) seen as the plants are, that walk and graze in
// their shadows, behind the crowns south of them and in front of those north (the picture's trees, live-pass.ts). They are
// a layer of the live layer: drawn over the slow picture from the page's own clock (between.ts `live`), never faded in over
// another picture. Two clocks drive them and the layer makes neither: the world's time and the share of the gap between the
// frame before and the frame now that has passed (where a member's birth or death stands, and where a herd has drifted
// to), and the page's real time (the gait and the small moves, so a slow world still shows walking legs). The layer keeps
// no timer: the map asks `moving` when it schedules the live layer (map.ts `ticks`). A member that crosses a cell edge
// between the two frames is not drawn by the per-pixel pass while it walks: a second pass draws it, one instanced quad per
// walker (walkers.wgsl, herds.ts `windowOf`), from the edge to its place or back.
import { DAY_S, Moment, between } from './between';
import { World, YEAR_MONTHS } from './data';
import { Draw, Pass, Texture, Uniforms, notMade } from './gpu';
import { groundDetail } from './detail';
import type { LiveFrame, LiveLayer } from './live-pass';
import type { Land } from './land';
import { KILLS_MOST, KILL_WORDS_DRAWN, SITES_SIDE, SLOTS, SLOT_TEXELS, SlotTable, TakerCell, Takers, WALKERS_MOST, WINDOW, readTakers, slotTable, windowOf } from './herds';
import { baked, lengthOf } from './animal-form';

/** Animals are drawn where a pixel of the screen takes no more than this many metres: farther, none shows (a herd's
 * patch is under a thousandth of the ground). */
const SHOWN_FAR_M = 40;
/** How strongly the animals cover the map. */
const ANIMAL_ALPHA = 1;
/** How often the live layer must be drawn anew for the animals' gait while some stand on their own in view, times a second:
 * a walk cycle's frames (`ANIMAL_WALK_FRAMES` of the bake) at a few strides a second (`GAIT_HZ` of them each second). */
export const GAIT_HZ = 10;
/** An animal is drawn (and so moves at the gait's pace) where its body is this many pixels long at least (swarm.wgsl
 * `ONE_BY_ONE_PX`); under that it is not drawn. */
export const SINGLE_FROM_PX = 0.6;

/** The four-wide members of the animals' uniforms before the takers' slots (lib/herd_marks.wgsl `Herds`), and all of them. */
const HEAD_VEC4S = 5;
/** The four-wide members of the walkers' list (lib/walkers.wgsl `Walkers`): four words each, a walker to a word. */
const WALKER_VEC4S = WALKERS_MOST / 4;
/** The kills' uniforms (lib/herd_marks.wgsl `Kills`): the walkers' and kills' numbers, then each kill's words. */
const KILL_VEC4S = 1 + KILLS_MOST * KILL_WORDS_DRAWN / 4;
const UNIFORM_VEC4S = HEAD_VEC4S + WINDOW * WINDOW * SLOTS * SLOT_TEXELS;

/** Where an animals' draw lies on the map (`Creatures.view`): its rectangle of the target (device px), the metres a pixel of the target
 * takes and the pixels of the screen to a css pixel, the draw's corner as a site cell and the metres into it, the squares' window
 * (west, east, north, south) and the moment. */
export interface HerdView { x0: number; y0: number; x1: number; y1: number; mpp: number; seen: number; whole: number[]; into: number[]; span: number[]; moment: Moment; detail: Texture }

/** The animals over the live map: what it reads (`set`), drawn by the GPU at every frame. */
export class Creatures implements LiveLayer {
  /** The live map, whose ground the animals stand on (none: a tape's map, no animal drawn). */
  land: Land | null = null;
  private world: World | null = null;
  /** The takers of the frame before and of the frame now, as the core sent them: the buffer of the frame now, to tell a
   * new one by. */
  private before: TakerCell[] | null = null;
  private after: Takers = { cells: [], flows: [], kills: [] };
  private source: Uint8Array | null = null;
  private table: SlotTable | null = null;
  private due = false;
  /** How many frames of takers came: what waits for the next frame (`Bodies`) tells it by this. */
  frames = 0;
  /** What `prepare` decided to draw: its rectangle of the screen (x, y, w, h px), the bindings of its draw (none: no animal
   * is drawn) and the walkers over an edge it draws one by one (`walkers`, their number `walking`). */
  private rect: number[] | null = null;
  private binds: Draw['binds'] = {};
  private walking = 0;
  /** Whether some animal in the last view is long enough to be drawn (`SINGLE_FROM_PX`) and the draw holds its squares. */
  shows = false;

  /** The takers `takers` (tape/src/herds.rs; the same buffer while they did not change) of world `w` at its frame, or none
   * (another view than the earth's, or a tape). */
  set(w: World | null, takers: Uint8Array | null): void {
    if (!w || !takers || !w.meta.herds) { this.world = null; this.source = null; this.before = null; this.after = { cells: [], flows: [], kills: [] }; return; }
    if (w !== this.world) { this.world = w; this.source = null; this.before = null; this.after = { cells: [], flows: [], kills: [] }; }
    if (takers === this.source) return;
    this.before = this.source ? this.after.cells : null;
    this.after = readTakers(takers, w.meta.herds);
    this.source = takers;
    this.frames++;
    this.due = true;
  }

  /** Make the table of slots of the takers, as they are now (`slotTable`). */
  private upload(w: World): void {
    if (!this.due && this.table) return;
    const m = w.meta;
    // (The month a kill is drawn for: the frame's, `Math.round(year * months)`.)
    this.table = slotTable(this.before, this.after, m.w, m.h, m.herds!.slots, Math.round(m.frames[0].year * YEAR_MONTHS));
    this.due = false;
  }

  /** Where the draw lies on the map for the frame `f`: the part of the view the map takes (device px, `x0`..`x1`, `y0`..`y1`), the
   * metres a pixel of the target and of the screen take, the draw's corner as a site cell and the metres into it (in double
   * precision, so the GPU's single precision only counts metres inside a site cell), the squares the view covers, and the
   * moment; none where the map is not in view. With `within` (device px: x0, y0, x1, y1), the part of the view inside it alone. */
  view(f: LiveFrame, within?: number[]): HerdView | null {
    const { gpu, ox, oy, s, d, w: W, h: H } = f, w = this.world;
    if (!w || !this.land?.lawBinds(gpu)) return null;
    const m = w.meta, mpp = m.cell_m / s;
    const x0 = Math.max(Math.floor(Math.max(ox, 0) * d), within?.[0] ?? 0), y0 = Math.max(Math.floor(Math.max(oy, 0) * d), within?.[1] ?? 0);
    const x1 = Math.min(Math.ceil(Math.min(ox + m.w * s, W) * d), within?.[2] ?? Infinity), y1 = Math.min(Math.ceil(Math.min(oy + m.h * s, H) * d), within?.[3] ?? Infinity);
    if (x1 <= x0 || y1 <= y0) return null;
    const span = [x0, x1, y0, y1].map((v, i) => Math.floor(((v / d - (i < 2 ? ox : oy)) * mpp) / m.cell_m - (i % 2 ? 1e-9 : 0)));
    const site = m.cell_m / SITES_SIDE, at = [(x0 / d - ox) * mpp, (y0 / d - oy) * mpp], whole = at.map(v => Math.floor(v / site));
    return { x0, y0, x1, y1, mpp, seen: d, whole, into: at.map((v, i) => v - whole[i] * site), span, moment: between.live(), detail: groundDetail(gpu) };
  }

  /** The animals' uniforms (lib/herd_marks.wgsl `Herds`) for view `v`, with the slots of the window whose first column and row are `window`. */
  uniforms(v: HerdView, window: number[], slots: Float32Array | null): Uniforms {
    const m = this.world!.meta, years = v.moment.worldS / (m.days_per_year * DAY_S);
    const u = new Uniforms(UNIFORM_VEC4S).vec4(v.into[0], v.into[1], v.mpp / v.seen, v.mpp / v.seen).ivec4(v.whole[0], v.whole[1], m.w, m.h)
      .vec4(m.cell_m, SITES_SIDE, this.land!.slopeRead(), ANIMAL_ALPHA).vec4(v.moment.share, years, v.moment.realS, v.detail.w > 1 ? 1 : 0).ivec4(window[0], window[1]);
    if (slots) new Float32Array(u.buffer, 16 * HEAD_VEC4S).set(slots);
    return u;
  }

  /** The world's description (none while no takers are held). */
  meta(): World['meta'] | null { return this.world && this.source ? this.world.meta : null; }

  /** The cell `id` of the latest frame of takers (none: it holds none). */
  cellOf(id: number): TakerCell | undefined { return this.after.cells.find(c => c.cell === id); }

  /** The slot table of the last two frames of takers (`slotTable`), made if a frame came since; none while no takers are held. */
  slots(): SlotTable | null {
    if (!this.world || !this.source) return null;
    this.upload(this.world);
    return this.table;
  }

  /** Decide the draw of the animals over a map whose corner is at (ox, oy) and whose square takes `s` css px, on a screen of `d`
   * px a css px, in a view `w` x `h` css px (the frame `f`). */
  prepare(f: LiveFrame): void {
    const { gpu, ox, oy, s, w: W, h: H } = f;
    this.rect = null;
    this.shows = false;
    const w = this.world, laws = this.land?.lawBinds(gpu), v = w && laws && this.source ? this.view(f) : null;
    if (!w || !laws || !v) return;
    const m = w.meta;
    // The squares the draw covers are the window of the squares whose takers it holds (a view of more draws none).
    if (v.mpp / v.seen > SHOWN_FAR_M || v.span[1] - v.span[0] >= WINDOW || v.span[3] - v.span[2] >= WINDOW) return;
    // Takers stand in view: some cell that holds them meets the squares in sight.
    const [west, north, east, south] = [-ox / s, -oy / s, (W - ox) / s, (H - oy) / s];
    const longest = Math.max(0, ...this.after.cells.filter(cell => cell.east > west && cell.west < east && cell.south > north && cell.north < south)
      .flatMap(cell => cell.slots.map(t => lengthOf(t.adultKg > 0 ? t.adultKg : t.youngKg))));
    if (baked() <= 0 || longest < SINGLE_FROM_PX * v.mpp / v.seen) return;
    this.upload(w);
    const u = this.uniforms(v, [v.span[0], v.span[2]], null);
    const near = windowOf(this.table!, m.w, m.h, m.herds!.slots, v.span[0], v.span[2], v.span[1] - v.span[0] + 1, v.span[3] - v.span[2] + 1);
    new Float32Array(u.buffer, 16 * HEAD_VEC4S).set(near.slots);
    const walkers = new Uniforms(WALKER_VEC4S);
    new Uint32Array(walkers.buffer).set(near.walkers);
    const kills = new Uniforms(KILL_VEC4S);
    new Uint32Array(kills.buffer).set([near.count, near.killCount], 0);
    new Uint32Array(kills.buffer, 16).set(near.kills);
    this.shows = true;
    // (Their programs are made in their turn; the frames go on meanwhile, and they draw once they are.)
    const missing = notMade(gpu, ['animals', 'walkers']);
    f.waiting.push(...missing);
    if (missing.length) return;
    this.rect = [v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0];
    this.binds = { ...laws, ...f.depth, 3: u.buffer, 4: walkers.buffer, 5: kills.buffer, 20: v.detail, 21: 'tile' };
    this.walking = near.count + 2 * near.killCount;
  }

  /** Draw the animals in `p`, as `prepare` decided: those that stand, pixel by pixel; then those that walk over an edge, each in a
   * quad of its own. */
  draw(p: Pass): void {
    if (!this.rect) return;
    p.draw('animals', { rect: this.rect, binds: this.binds }, true);
    if (this.walking > 0) p.draw('walkers', { rect: this.rect, binds: this.binds, instances: this.walking }, true);
  }

  /** The period, ms, of the animals' gait while some stand on their own in view (the live layer is drawn anew at it, map.ts `ticks`). */
  moving(): number | null { return this.shows ? 1000 / GAIT_HZ : null; }
}
