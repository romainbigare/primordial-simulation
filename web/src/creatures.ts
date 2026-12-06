// The animals of the live map (handover 10.4): the takers of each square as the core's frames bring them (herds.ts), drawn by
// the GPU over the map at every frame (web/shaders/lib/herd_marks.wgsl, drawn by members.wgsl): far away not at all, then
// single animals, sprites of real animals (web/textures/bake/animals.cjs) seen as the plants are, that walk and graze in
// their shadows, behind the crowns south of them and in front of those north (the picture's trees, live-pass.ts). They are
// a layer of the live layer: drawn over the slow picture from the page's own clock (between.ts `live`), never faded in over
// another picture. Two clocks drive them and the layer makes neither: the world's time and the share of the gap between the
// frame before and the frame now that has passed (where a member's birth or death stands, and the part of its range a herd
// uses), and the page's real time (a herd's day on its way at real speeds, the gait and the small moves). The layer keeps
// no timer: the map asks `moving` when it schedules the live layer (map.ts `ticks`). Each member is a quad of its own: the
// members of the herds in view, listed here from the north at each frame (`listed`, herd-places.ts `herdAt`), then the
// members that cross a cell edge between the two frames (herds.ts `windowOf`), then the kills' scenes.
import { DAY_S, between } from './between';
import { World, YEAR_MONTHS } from './data';
import { Draw, Pass, Uniforms, notMade } from './gpu';
import { groundDetail } from './detail';
import type { LiveFrame, LiveLayer } from './live-pass';
import type { Land } from './land';
import { HERDS_LISTED, KILLS_MOST, KILL_WORDS_DRAWN, MEMBERS_LISTED, SITES_SIDE, SLOTS, SLOT_TEXELS, SlotTable, TakerCell, Takers, WALKERS_MOST, WINDOW, readTakers, slotTable, windowOf } from './herds';
import { Herd, herdAt, herdsOf } from './herd-places';
import { clockOf } from './herd-way';
import { GRID, HerdGrounds, SHORES, herdGroundsOf } from './herd-ground';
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
const SINGLE_FROM_PX = 0.6;

/** The four-wide members of the animals' uniforms before the takers' slots (lib/herd_marks.wgsl `Herds`), and all of them. */
const HEAD_VEC4S = 5;
/** The four-wide members of the walkers' list (members.wgsl `Walkers`): four words each, a walker to a word. */
const WALKER_VEC4S = WALKERS_MOST / 4;
/** The kills' uniforms (lib/herd_walks.wgsl `Kills`): the walkers' and kills' numbers, then each kill's words. */
const KILL_VEC4S = 1 + KILLS_MOST * KILL_WORDS_DRAWN / 4;
/** The herds' uniforms (lib/herd_marks.wgsl `Roams`): the real clock, the herds and members listed, each slot's ways, then the
 * herds' words and their first instances. */
const ROAM_HEAD_VEC4S = 2, ROAM_SLOT_VEC4S = WINDOW * WINDOW * SLOTS, ROAM_VEC4S = ROAM_HEAD_VEC4S + ROAM_SLOT_VEC4S + HERDS_LISTED / 2;
/** The ground herds go their ways over (lib/herd_ground.wgsl `Grounds`): each square's cells, a byte each, then its shore places. */
const GROUND_CELL_BYTES = WINDOW * WINDOW * GRID * GRID, GROUND_VEC4S = GROUND_CELL_BYTES / 16 + WINDOW * WINDOW * SHORES;
/** Mirrors of lib/herd_flock.wgsl: the lengths from one member to the next as a herd walks and the most more of them, the
 * most body lengths a straggler walks farther back, how far a line along a shore stretches a herd's places, and how far an
 * animal's shadow reaches from its foot, in body lengths. A member stands within its herd's radius of its place, and walks
 * to new places within as far again (`SHUFFLE_REACH`). */
const FOLLOW_LENGTHS = 1.3, FOLLOW_VARY = 0.6, STRAGGLE_MOST = 14, SHORE_STRETCH = 1.6, SHADOW_REACH = 2.4;
const UNIFORM_VEC4S = HEAD_VEC4S + WINDOW * WINDOW * SLOTS * SLOT_TEXELS;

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
  /** The herds of the table (herd-places.ts `herdsOf`), whose middles the draw's list is chosen by. */
  private herds: Herd[] = [];
  private due = false;
  /** What `prepare` decided to draw: its rectangle of the screen (x, y, w, h px), the bindings of its draw (none: no animal
   * is drawn) and the walkers over an edge it draws one by one (`walkers`, their number `walking`). */
  private rect: number[] | null = null;
  private binds: Draw['binds'] = {};
  private instances = 0;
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
    this.due = true;
  }

  /** Make the table of slots of the takers, as they are now (`slotTable`). */
  private upload(w: World): void {
    if (!this.due && this.table) return;
    const m = w.meta;
    // (The month a kill is drawn for: the frame's, `Math.round(year * months)`.)
    this.table = slotTable(this.before, this.after, m.w, m.h, m.herds!.slots, Math.round(m.frames[0].year * YEAR_MONTHS), m.cell_m);
    // (Every herd is listed: the GPU leaves out those with no dry home, by the tiles it draws with, `herd_home`.)
    this.herds = herdsOf(this.before, this.after, m.w, m.h, m.herds!.slots, m.cell_m, new Uint8Array(m.w * m.h), () => null);
    this.due = false;
  }

  /** Decide the draw of the animals over a map whose corner is at (ox, oy) and whose square takes `s` css px, on a screen of `d`
   * px a css px, in a view `w` x `h` css px (the frame `f`). */
  prepare(f: LiveFrame): void {
    const { gpu, ox, oy, s, d, w: W, h: H } = f;
    this.rect = null;
    this.shows = false;
    const w = this.world, laws = this.land?.lawBinds(gpu);
    if (!w || !laws || !this.source) return;
    const m = w.meta, mpp = m.cell_m / s, seen = d;
    if (mpp / seen > SHOWN_FAR_M) return;
    // The map's part of the view, on whole device pixels.
    const x0 = Math.max(Math.floor(Math.max(ox, 0) * d), 0), y0 = Math.max(Math.floor(Math.max(oy, 0) * d), 0);
    const x1 = Math.ceil(Math.min(ox + m.w * s, W) * d), y1 = Math.ceil(Math.min(oy + m.h * s, H) * d);
    if (x1 <= x0 || y1 <= y0) return;
    // Takers stand in view: some cell that holds them meets the squares in sight.
    const [west, north, east, south] = [-ox / s, -oy / s, (W - ox) / s, (H - oy) / s];
    const longest = Math.max(0, ...this.after.cells.filter(cell => cell.east > west && cell.west < east && cell.south > north && cell.north < south)
      .flatMap(cell => cell.slots.map(t => lengthOf(t.adultKg > 0 ? t.adultKg : t.youngKg))));
    if (baked() <= 0 || longest < SINGLE_FROM_PX * mpp / seen) return;
    // The squares the draw covers are the window of the squares whose takers it holds (a view of more draws none).
    const span = [x0, x1, y0, y1].map((v, i) => Math.floor(((v / d - (i < 2 ? ox : oy)) * mpp) / m.cell_m - (i % 2 ? 1e-9 : 0)));
    if (span[1] - span[0] >= WINDOW || span[3] - span[2] >= WINDOW) return;
    this.upload(w);
    const site = m.cell_m / SITES_SIDE;
    // The draw's corner as a site cell and the metres into it, in double precision, so the GPU's single precision only counts
    // metres inside a site cell.
    const at = [(x0 / d - ox) * mpp, (y0 / d - oy) * mpp], whole = at.map(v => Math.floor(v / site)), into = at.map((v, i) => v - whole[i] * site);
    const moment = between.live(), detail = groundDetail(gpu), years = moment.worldS / (m.days_per_year * DAY_S);
    const u = new Uniforms(UNIFORM_VEC4S).vec4(into[0], into[1], mpp / d, mpp / seen).ivec4(whole[0], whole[1], m.w, m.h)
      .vec4(m.cell_m, SITES_SIDE, this.land!.slopeRead(), ANIMAL_ALPHA).vec4(moment.share, years, moment.realS, detail.w > 1 ? 1 : 0).ivec4(span[0], span[2]);
    const near = windowOf(this.table!, m.w, m.h, m.herds!.slots, span[0], span[2], span[1] - span[0] + 1, span[3] - span[2] + 1);
    new Float32Array(u.buffer, 16 * HEAD_VEC4S).set(near.slots);
    const view = [west, north, east, south].map(v => v * m.cell_m) as [number, number, number, number];
    const grounds = herdGroundsOf(this.land!.tiles, m.w, m.cell_m);
    const list = this.listed(span, view, years, moment.ms, m.cell_m, SINGLE_FROM_PX * mpp / seen, grounds);
    const roams = new ArrayBuffer(16 * ROAM_VEC4S), clock = clockOf(moment.ms);
    new Float32Array(roams).set(clock, 0);
    new Uint32Array(roams).set([list.refs.length, list.members], 4);
    new Float32Array(roams, 16 * ROAM_HEAD_VEC4S).set(near.roams);
    new Uint32Array(roams, 16 * (ROAM_HEAD_VEC4S + ROAM_SLOT_VEC4S)).set(list.refs);
    new Uint32Array(roams, 16 * (ROAM_HEAD_VEC4S + ROAM_SLOT_VEC4S) + 4 * HERDS_LISTED).set(list.starts);
    const walkers = new Uniforms(WALKER_VEC4S);
    new Uint32Array(walkers.buffer).set(near.walkers);
    const kills = new Uniforms(KILL_VEC4S);
    new Uint32Array(kills.buffer).set([near.count, near.killCount], 0);
    new Uint32Array(kills.buffer, 16).set(near.kills);
    const ground = new ArrayBuffer(16 * GROUND_VEC4S), cells = new Uint8Array(ground, 0, GROUND_CELL_BYTES), shores = new Float32Array(ground, GROUND_CELL_BYTES);
    for (let k = 0; k < WINDOW * WINDOW; k++) {
      const sx = span[0] + (k % WINDOW), sy = span[2] + Math.floor(k / WINDOW);
      if (sx > span[1] || sy > span[3] || sx >= m.w || sy >= m.h) continue;
      const g = grounds.of(sx, sy);
      cells.set(g.cells, k * GRID * GRID);
      shores.set(g.shores, k * 4 * SHORES);
    }
    this.shows = true;
    // (Their programs are made in their turn; the frames go on meanwhile, and they draw once they are.)
    const missing = notMade(gpu, ['members']);
    f.waiting.push(...missing);
    if (missing.length) return;
    this.rect = [x0, y0, x1 - x0, y1 - y0];
    this.binds = { ...laws, ...f.depth, 3: u.buffer, 4: walkers.buffer, 5: kills.buffer, 6: roams, 7: ground, 20: detail, 21: 'tile' };
    this.instances = list.members + near.count + 2 * near.killCount;
  }

  /** The herds the draw lists, from the north (their middles at the world's time `years` and the real time `ms`): of the squares
   * `span` (west, east, north, south), those whose animals are drawn (`least` m long at least) and stand within the rectangle
   * `view` (m from the map's corner: west, north, east, south) or reach it, as many as `HERDS_LISTED` and `MEMBERS_LISTED` hold;
   * each herd's word (its square of the window, slot and rank) and its first instance, and all their members; over the ground
   * `grounds` holds. */
  private listed(span: number[], view: [number, number, number, number], years: number, ms: number, cellM: number, least: number, grounds: HerdGrounds): { refs: number[]; starts: number[]; members: number } {
    const near: { d: Herd; y: number }[] = [];
    for (const d of this.herds) {
      if (d.sx < span[0] || d.sx > span[1] || d.sy < span[2] || d.sy > span[3] || d.length < least) continue;
      const [x, y] = herdAt(d, years, ms, cellM, grounds), reach = SHORE_STRETCH * 2 * d.radius + (FOLLOW_LENGTHS * (1 + FOLLOW_VARY) * d.drawn + STRAGGLE_MOST + SHADOW_REACH) * d.length;
      if (x + reach < view[0] || x - reach > view[2] || y + reach < view[1] || y - reach > view[3]) continue;
      near.push({ d, y });
    }
    near.sort((a, b) => a.y - b.y);
    const refs: number[] = [], starts: number[] = [];
    let members = 0;
    for (const { d } of near) {
      if (refs.length >= HERDS_LISTED || members + d.drawn > MEMBERS_LISTED) break;
      refs.push(((d.sy - span[2]) * WINDOW + d.sx - span[0]) | d.slot << 5 | d.rank << 8);
      starts.push(members);
      members += d.drawn;
    }
    return { refs, starts, members };
  }

  /** Draw the animals in `p`, as `prepare` decided, each in a quad of its own. */
  draw(p: Pass): void {
    if (this.rect && this.instances > 0) p.draw('members', { rect: this.rect, binds: this.binds, instances: this.instances }, true);
  }

  /** The period, ms, of the animals' gait while some stand on their own in view (the live layer is drawn anew at it, map.ts `ticks`). */
  moving(): number | null { return this.shows ? 1000 / GAIT_HZ : null; }
}
