// The animals of the live map (handover 10.4): the takers of each square as the core's frames bring them (herds.ts), drawn by the GPU
// over the map at every frame (web/shaders/lib/herd_marks.wgsl, drawn by members.wgsl): far away not at all, then single animals,
// sprites of real animals (web/textures/bake/animals.cjs) seen as the plants are, that walk and graze in their shadows, behind the
// crowns south of them and in front of those north (the picture's trees, live-pass.ts). They are a layer of the live layer: drawn
// over the slow picture from the page's own clock (between.ts `live`), never faded in over another picture. Where each body stands
// is a function of the page's real clock alone: the groups' timetable (walk-timetable.ts) says where each goes, in motion keys of
// constant velocity (walk-keys.ts) that the GPU plays; the world's time only says who exists (a member that is born or dies fades
// in or out in place, walk-group.ts). While play is a time-lapse (timelapse.ts) the bodies fade out and none is drawn (lapse-view.ts shows where
// each kind lives instead); they fade back in at their places of the real clock. The layer keeps no timer: the map asks `moving` when it schedules the live layer (map.ts
// `ticks`), at the pace of the gait where a body long enough steps, else as often as the fastest body needs to move a pixel at a time. Each body is a quad of its own: the bodies of the groups
// in view, listed from the north, then the bodies the kills' scenes hold (walk-chases.ts).
import { Moment, between } from './between';
import { GaitPace } from './pace';
import { World, YEAR_MONTHS } from './data';
import { Draw, Pass, Texture, Uniforms, notMade } from './gpu';
import { animalsWanted, groundAnimals, groundDetail } from './detail';
import type { LiveFrame, LiveLayer } from './live-pass';
import type { Land } from './land';
import type { Nav } from './walk/walk-types';
import { SITES_SIDE, SlotTable, TakerCell, TakerFlow, Takers, readTakers } from './herds';
import type { CoverField } from './canopy';
import { baked } from './animal-form';
import { BodyRef, KeyBook } from './walk/walk-keys';
import { BIND, HERD_SLOTS, SHADOW_REACH } from './layout';
import { WalkNav } from './walk/walk-nav';
import { coverOf, navOf } from './walk/walk-nav-world';
import { Timetable, Timetables } from './walk/walk-timetable';
import type { TrailBook } from './trail-book';
import type { Chases } from './walk/walk-chases';
import { placeOf } from './walk/walk-chase';
import type { WalkGroup } from './walk/walk-group';
import type { Lapse } from './timelapse';
import { NAV_TILES } from './ground';

/** Animals are drawn where a pixel of the screen takes no more than this many metres: farther, none shows (a herd's
 * patch is under a thousandth of the ground). */
const SHOWN_FAR_M = 40;
/** The live layer is drawn this many times a second while the bodies fade out or in (timelapse.ts). */
const FADE_HZ = 30;
/** The live layer is drawn anew as often as the fastest body needs to move this many pixels a draw, and between these rates, a
 * second: a body that moves is drawn at least a few times a second, the card's own rate is the most. */
const PIXELS_A_DRAW = 1, REDRAW_HZ = [2, 60];
/** While a body that steps is this many pixels long at least, its legs show: the layer beats at the pace of its gait (`GaitPace`, at most
 * 30 a second) whatever the pixels a draw say. */
const GAIT_FROM_PX = 12;
/** Where no body moves the layer is drawn when the next key begins or ends, and within these ms of now at least and at most. */
const STILL_BEAT_MS = [1000 / REDRAW_HZ[1], 4000];
/** The period, ms, at which the draw is tried again while the ground of a square in sight is not read. */
const READ_RETRY_MS = 250;
/** A frame makes groups (walk-timetable.ts `startFrame`) for no more than this long, ms, and the draw is tried again this soon, ms,
 * while some are left to make: a dense square's groups come over a few frames and no frame stops for them. */
const GROUP_BUILD_MS = 12, BUILD_RETRY_MS = 20;
/** A frame plans groups' bouts (walk-group.ts `settle`) for no more than this long, ms: the groups that have no plan wait for the frames after. */
const PLAN_MS = 8;
/** An animal is drawn (and so moves at the gait's pace) where its body is this many pixels long at least (swarm.wgsl
 * `ONE_BY_ONE_PX`); under that it is not drawn. */
export const SINGLE_FROM_PX = 0.6;
/** The squares about the view whose groups are made ahead, so a pan finds them ready (where their ground is kept with the view's). */
const GROUP_MARGIN_SQUARES = 1;
/** A group's middle stays within this many of its range radii of its home (a leg is straight and inside the range, walk-group.ts), so a
 * group whose home is farther off the view than that is left out without working out where it is. */
const HOME_ROAM_REACH = 1.5;
/** The animals' sprites are on the card (detail.ts `animalsWanted`) while an animal stands within this many widths and heights of the view
 * past each of its edges: one that walks in finds them loaded. */
export const ANIMALS_NEAR_VIEWS = 1;

/** The four-wide members of the animals' uniforms (lib/herd_marks.wgsl `Herds`). */
const HEAD_VEC4S = 4;

/** Where an animals' draw lies on the map (`Creatures.view`): its rectangle of the target (device px), the metres a pixel of the target
 * takes and the pixels of the screen to a css pixel, the draw's corner as a site cell and the metres into it, the squares in view
 * (west, east, north, south) and the moment. */
export interface HerdView { x0: number; y0: number; x1: number; y1: number; mpp: number; seen: number; whole: number[]; into: number[]; span: number[]; moment: Moment; detail: Texture; animals: Texture }

/** The bodies of the groups in view: the rows of the key texture and the name of that layout. */
interface Bodies { refs: BodyRef[]; layout: string }

/** The animals over the live map: what it reads (`set`), drawn by the GPU at every frame. */
export class Creatures implements LiveLayer {
  /** The kills' scenes, the trails' book and the time-lapse the animals are drawn by (page-parts.ts makes them: other layers read them too). */
  constructor(readonly chases: Chases, readonly trails: TrailBook, private lapse: Lapse) {}

  /** The live map, whose ground the animals stand on (none: a tape's map, no animal drawn). */
  land: Land | null = null;
  private world: World | null = null;
  private readonly tables = new Timetables();
  /** The takers of the frame before and of the frame now, as the core sent them: the buffer of the frame now, to tell a
   * new one by. */
  private before: TakerCell[] | null = null;
  private after: Takers = { cells: [], flows: [], kills: [] };
  private source: Uint8Array | null = null;
  /** The cover's field of the live map (none: no cover read yet), what the groups' ways read the trees' cover by. */
  field: () => CoverField | null = () => null;
  private navKept: { land: Land; nav: WalkNav } | null = null;
  private keys: KeyBook | null = null;
  /** The bodies listed at the last draw, and the name of that layout. */
  private bodies: Bodies | null = null;
  /** How many frames of takers came: what waits for the next frame (`Bodies`) tells it by this. */
  frames = 0;
  /** What `prepare` decided to draw: its rectangle of the screen (x, y, w, h px), the bindings of its draw (none: no animal
   * is drawn) and its instances. */
  private rect: number[] | null = null;
  private binds: Draw['binds'] = {};
  private instances = 0;
  /** The rate the layer is drawn at while some body is in view, a second (`moving`), and where no body moves, the ms to the next key
   * (none: some moves); how often its gait may beat on this card (timed by `timed`). */
  private hz = REDRAW_HZ[0];
  private stillMs: number | null = null;
  private readonly pace = new GaitPace();
  /** Whether the look of some body changes by the clock (a fade, a growth) at the last draw. */
  private changes = false;
  /** Whether some animal in the last view is long enough to be drawn (`SINGLE_FROM_PX`) and the draw holds its squares. */
  shows = false;
  /** Whether a square in sight has ground not read yet: its animals wait, and the draw is tried again (`READ_RETRY_MS`). */
  private reading = false;
  /** Whether a square the view covers has ground not read yet, in a view of few enough squares for the walk's tiles to hold them all
   * (`NAV_TILES`): the picture is not whole while it does. */
  private holding = false;
  /** Whether a square in view has groups still to make (`Timetable.building`), or groups near the view still to plan (`WalkGroup.settle`). */
  private building = false;
  private planning = false;
  /** Whether a group stands within `ANIMALS_NEAR_VIEWS` of the view at the last draw (its animals' sprites are wanted). */
  private near = false;
  /** Whether the bodies are fading out or in (timelapse.ts) at the last draw. */
  private fading = false;

  /** The takers `takers` (view/src/herds.rs; the same buffer while they did not change) of world `w` at its frame, or none
   * (another view than the earth's, or a tape). */
  set(w: World | null, takers: Uint8Array | null): void {
    if (!w || !takers) { this.world = null; this.source = null; this.before = null; this.after = { cells: [], flows: [], kills: [] }; return; }
    if (w !== this.world) { this.world = w; this.source = null; this.before = null; this.after = { cells: [], flows: [], kills: [] }; }
    if (takers === this.source) return;
    this.before = this.source ? this.after.cells : null;
    this.after = readTakers(takers);
    this.source = takers;
    this.frames++;
  }

  /** The timetable of the groups of the takers now, over the ground the page holds, made at the real time `nowS` (none while no
   * takers are held). */
  walk(nowS: number): Timetable | null {
    const w = this.world, land = this.land;
    if (!w || !land || !this.source) return null;
    const m = w.meta;
    const table = this.tables.of(this.source, this.before, this.after, m.w, HERD_SLOTS, Math.round(m.frames[0].year * YEAR_MONTHS), m.cell_m, this.nav(land), nowS, PLAN_MS);
    this.trails.use(table);
    return table;
  }

  /** The ground the groups walk over (walk-nav.ts), one for each land. */
  private nav(land: Land): WalkNav {
    if (this.navKept?.land !== land) {
      const cover = coverOf(this.field, this.world!.meta.cell_m);
      this.navKept = { land, nav: navOf(land, cover.canopy, cover.undergrowth) };
    }
    return this.navKept.nav;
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
    return { x0, y0, x1, y1, mpp, seen: d, whole, into: at.map((v, i) => v - whole[i] * site), span, moment: between.live(), detail: groundDetail(gpu), animals: groundAnimals(gpu) };
  }

  /** The animals' uniforms (lib/herd_marks.wgsl `Herds`) for view `v`, the keys played at `keyS` s from their epoch, the animals
   * covering the map as much as `alpha`. */
  uniforms(v: HerdView, keyS = 0, alpha = 1): Uniforms {
    const m = this.world!.meta;
    return new Uniforms(HEAD_VEC4S).vec4(v.into[0], v.into[1], v.mpp / v.seen, v.mpp / v.seen).ivec4(v.whole[0], v.whole[1], m.w, m.h)
      .vec4(m.cell_m, SITES_SIDE, this.land!.slopeRead(), alpha).vec4(v.moment.share, keyS, v.moment.realS, v.animals.w > 1 ? 1 : 0);
  }

  /** The world's description (none while no takers are held). */
  meta(): World['meta'] | null { return this.world && this.source ? this.world.meta : null; }

  /** The slots of the squares at the latest frame of takers, as the walk reads them (none while no takers are held): what the
   * time-lapse shows where each kind lives by (lapse-view.ts). */
  slotsAt(nowS: number): SlotTable | null { return this.walk(nowS)?.table ?? null; }

  /** The cells of the latest frame of takers and the lots that landed in the month before it. */
  moved(): { cells: TakerCell[]; flows: TakerFlow[] } { return this.after; }

  /** The ground the walk goes over (none while the map holds no land): what the time-lapse's ways and masks are made over. */
  ground(): Nav | null { return this.land ? this.nav(this.land) : null; }

  /** The world the takers are of (none: no takers held). */
  current(): World | null { return this.world && this.source ? this.world : null; }

  /** The cell `id` of the latest frame of takers (none: it holds none). */
  cellOf(id: number): TakerCell | undefined { return this.after.cells.find(c => c.cell === id); }

  /** The groups of the squares `span` (west, east, north, south) and a margin, those whose bodies are drawn (`least` m long at
   * least) and stand within the rectangle `view` (m from the map's corner: west, north, east, south) or reach it at real time `t`,
   * from the north. */
  private groupsIn(table: Timetable, span: number[], view: number[], least: number, t: number): WalkGroup[] {
    const m = this.world!.meta, out: { g: WalkGroup; y: number }[] = [];
    // (The margin is made ahead only where its ground is kept with the view's: else its tiles would push out those in sight.)
    const [across, down] = [span[1] - span[0] + 1, span[3] - span[2] + 1];
    const margin = (across + 2 * GROUP_MARGIN_SQUARES) * (down + 2 * GROUP_MARGIN_SQUARES) <= NAV_TILES ? GROUP_MARGIN_SQUARES : 0;
    for (let sy = Math.max(span[2] - margin, 0); sy <= Math.min(span[3] + margin, m.h - 1); sy++) {
      for (let sx = Math.max(span[0] - margin, 0); sx <= Math.min(span[1] + margin, m.w - 1); sx++) {
        if (!table.readable(sx, sy)) {
          this.reading = true;
          if (sx >= span[0] && sx <= span[1] && sy >= span[2] && sy <= span[3] && across * down <= NAV_TILES) this.holding = true;
        }
        for (const g of table.groupsIn(sx, sy, true, least)) {
          if (g.spec.adultM < least) continue;
          const roam = g.spec.range * HOME_ROAM_REACH + g.reachM;
          if (g.home[0] + roam < view[0] || g.home[0] - roam > view[2] || g.home[1] + roam < view[1] || g.home[1] - roam > view[3]) continue;
          if (!g.settle(t)) { this.planning = true; continue; }
          const [x, y] = g.middleAt(t), reach = g.reachM + SHADOW_REACH * g.spec.adultM;
          const [wide, high] = [view[2] - view[0], view[3] - view[1]].map(side => side * ANIMALS_NEAR_VIEWS);
          if (x + reach >= view[0] - wide && x - reach <= view[2] + wide && y + reach >= view[1] - high && y - reach <= view[3] + high) this.near = true;
          if (x + reach < view[0] || x - reach > view[2] || y + reach < view[1] || y - reach > view[3]) continue;
          out.push({ g, y: g.home[1] });
        }
      }
    }
    return out.sort((a, b) => a.y - b.y).map(o => o.g);
  }

  /** The bodies of `groups` at real time `t` (those that show and are in no scene) and those the scenes hold, and the name of that
   * layout of rows. The bodies are listed again only when the name changes (the groups, their censuses and the scenes are in it). */
  private bodiesOf(groups: WalkGroup[], t: number): Bodies {
    const layout = groups.map(g => `${g.id}.${g.census.revision}.${g.fading(t) ? 1 : 0}`).join(',') + '|' + this.chases.layout();
    if (this.bodies?.layout === layout) return this.bodies;
    const refs: BodyRef[] = [];
    for (const g of groups) {
      for (let rank = g.ranks[0]; rank < g.ranks[0] + g.census.most; rank++) {
        if (this.chases.holds(placeOf(g, rank)) || !g.visible(rank, t)) continue;
        refs.push({ group: g, rank });
      }
    }
    refs.push(...this.chases.bodies());
    return (this.bodies = { refs, layout });
  }

  /** Decide the draw of the animals over a map whose corner is at (ox, oy) and whose square takes `s` css px, on a screen of `d`
   * px a css px, in a view `w` x `h` css px (the frame `f`). */
  prepare(f: LiveFrame): void {
    const { gpu, ox, oy, s, w: W, h: H } = f;
    this.rect = null;
    this.fading = false;
    this.shows = false;
    this.reading = false;
    this.holding = false;
    this.building = false;
    this.planning = false;
    this.near = false;
    const w = this.world, laws = this.land?.lawBinds(gpu), v = w && laws && this.source ? this.view(f) : null;
    if (!w || !laws || !v) return;
    const m = w.meta;
    if (v.mpp / v.seen > SHOWN_FAR_M) return;
    // Takers stand in view: some cell that holds them meets the squares in sight.
    const [west, north, east, south] = [-ox / s, -oy / s, (W - ox) / s, (H - oy) / s];
    if (baked() <= 0) return;
    const t = v.moment.ms / 1000, alpha = 1 - this.lapse.share(t);
    this.fading = this.lapse.fading(t);
    if (alpha <= 0) return;
    const table = this.walk(t);
    if (!table) return;
    table.startFrame(GROUP_BUILD_MS);
    const least = SINGLE_FROM_PX * v.mpp / v.seen;
    const groups = this.groupsIn(table, v.span, [west, north, east, south].map(x => x * m.cell_m), least, t);
    this.shows = groups.length > 0 || this.chases.any();
    if (this.near || this.shows) animalsWanted(v.mpp / v.seen);
    for (const g of groups) g.census.settle(t, between.length() / 1000, !between.running());
    this.building = table.building || this.planning;
    if (!this.shows) return;
    if (!this.lapse.wants) this.chases.consider(table, groups, this.nav(this.land!), t);
    const body = this.bodiesOf(groups, t), keys = this.keys ??= new KeyBook(gpu);
    const count = keys.update(body.refs, body.layout, t);
    const metres = v.mpp / v.seen, gait = keys.steppingM / metres >= GAIT_FROM_PX;
    this.hz = gait ? this.pace.fps() : Math.min(REDRAW_HZ[1], Math.max(REDRAW_HZ[0], keys.fastestMs / metres / PIXELS_A_DRAW));
    this.stillMs = keys.fastestMs > 0 ? null : Math.min(Math.max((keys.nextS - t) * 1000, STILL_BEAT_MS[0]), STILL_BEAT_MS[1]);
    this.changes = keys.changing;
    // (Their programs are made in their turn; the frames go on meanwhile, and they draw once they are.)
    const missing = notMade(gpu, ['members']);
    f.waiting.push(...missing);
    if (missing.length) return;
    this.rect = [v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0];
    this.binds = { ...laws, ...f.depth, [BIND.herds]: this.uniforms(v, t - keys.epochS, alpha).buffer, [BIND.detailTex]: v.detail, [BIND.detailSampler]: 'tile', [BIND.animalsTex]: v.animals, [BIND.keys]: keys.texture };
    this.instances = count;
  }

  /** Draw the animals in `p`, as `prepare` decided, each in a quad of its own. */
  draw(p: Pass): void {
    if (this.rect && this.instances > 0) p.draw('members', { rect: this.rect, binds: this.binds, instances: this.instances }, true);
  }

  /** Whether a square in sight has ground not read yet (the animals there are not drawn). */
  unread(): boolean { return this.holding || this.building; }

  /** The period, ms, at which the animals are drawn anew while some are in view (map.ts `ticks`): at the pace of the gait where a body
   * long enough steps, else as often as the fastest needs to move a pixel at a time; where none moves, when the next key begins or ends. */
  moving(): number | null {
    const still = this.shows ? this.stillMs ?? 1000 / this.hz : this.reading ? READ_RETRY_MS : null;
    const period = this.fading || this.changes ? Math.min(still ?? Infinity, 1000 / FADE_HZ) : still;
    return this.building ? Math.min(period ?? BUILD_RETRY_MS, BUILD_RETRY_MS) : period;
  }

  /** The period, ms, where the map is drawn at fewer pixels than the screen's: no faster than the slowest step of the gait's pace. */
  slow(): number | null {
    const period = this.moving();
    return period === null || !this.shows ? null : Math.max(period, 1000 / this.pace.slowest);
  }

  /** Take the time `ms` a beat of the live layer took the card: the gait's pace steps down where it takes too much of its step. */
  timed(ms: number): void { if (this.rect && this.instances > 0) this.pace.time(ms, performance.now()); }
}
