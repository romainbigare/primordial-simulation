// The animals of the live map (handover 10.4): the takers of each square as the core's frames bring them (herds.ts), drawn by the GPU
// over the map at every frame (web/shaders/lib/herd_marks.wgsl, drawn by members.wgsl): far away not at all, then single animals,
// sprites of real animals (web/textures/bake/animals.cjs) seen as the plants are, that walk and graze in their shadows, behind the
// crowns south of them and in front of those north (the picture's trees, live-pass.ts). They are a layer of the live layer: drawn
// over the slow picture from the page's own clock (between.ts `live`), never faded in over another picture. Where each body stands
// is a function of the page's real clock alone: the groups' timetable (walk-timetable.ts) says where each goes, in motion keys of
// constant velocity (walk-keys.ts) that the GPU plays; the world's time only says who exists (a member that is born or dies fades
// in or out in place, walk-group.ts). The layer keeps no timer: the map asks `moving` when it schedules the live layer (map.ts
// `ticks`), as often as the fastest body needs to move a pixel at a time. Each body is a quad of its own: the bodies of the groups
// in view, listed from the north, then the kills' scenes.
import { Moment, between } from './between';
import { World, YEAR_MONTHS } from './data';
import { Draw, Pass, Texture, Uniforms, notMade } from './gpu';
import { groundDetail } from './detail';
import type { LiveFrame, LiveLayer } from './live-pass';
import type { Land } from './land';
import { KILLS_MOST, SITES_SIDE, TakerCell, Takers, readTakers } from './herds';
import type { CoverField } from './canopy';
import { baked } from './animal-form';
import { BodyRef, KeyBook } from './walk-keys';
import { WalkNav, coverOf, navOf } from './walk-nav';
import { Timetable, timetableFor } from './walk-timetable';
import type { WalkGroup } from './walk-group';
import { bodiesShown } from './walk-census';
import { lowbias } from './walk-seed';

/** Animals are drawn where a pixel of the screen takes no more than this many metres: farther, none shows (a herd's
 * patch is under a thousandth of the ground). */
const SHOWN_FAR_M = 40;
/** How strongly the animals cover the map. */
const ANIMAL_ALPHA = 1;
/** The live layer is drawn anew as often as the fastest body needs to move this many pixels a draw, and between these rates, a
 * second: a creeping body is drawn at least a few times a second (its key changes), the card's own rate is the most. */
const PIXELS_A_DRAW = 1, REDRAW_HZ = [2, 60];
/** The period, ms, at which the draw is tried again while the ground of a square in sight is not read. */
const READ_RETRY_MS = 250;
/** An animal is drawn (and so moves at the gait's pace) where its body is this many pixels long at least (swarm.wgsl
 * `ONE_BY_ONE_PX`); under that it is not drawn. */
export const SINGLE_FROM_PX = 0.6;
/** The squares about the view whose groups are made ahead, so a pan finds them ready. */
const GROUP_MARGIN_SQUARES = 1;
/** A group's middle stays within this many of its range radii of its home (a leg is straight and inside the range, walk-group.ts), so a
 * group whose home is farther off the view than that is left out without working out where it is. */
const HOME_ROAM_REACH = 1.5;

/** The four-wide members of the animals' uniforms (lib/herd_marks.wgsl `Herds`). */
const HEAD_VEC4S = 4;
/** The kills' uniforms (lib/herd_walks.wgsl `Kills`): the kills' and bodies' numbers, then each kill's words. */
const KILL_VEC4S = 1 + KILLS_MOST;
/** The most a body's shadow reaches from its foot, in body lengths (lib/herd_marks.wgsl `SHADOW_REACH`). */
const SHADOW_REACH = 2.4;
/** The key texture's binding in members.wgsl. */
const KEYS_BINDING = 39;

/** Where an animals' draw lies on the map (`Creatures.view`): its rectangle of the target (device px), the metres a pixel of the target
 * takes and the pixels of the screen to a css pixel, the draw's corner as a site cell and the metres into it, the squares in view
 * (west, east, north, south) and the moment. */
export interface HerdView { x0: number; y0: number; x1: number; y1: number; mpp: number; seen: number; whole: number[]; into: number[]; span: number[]; moment: Moment; detail: Texture }

/** The bodies of the groups in view: the rows of the key texture, the name of that layout and the kills' words. */
interface Bodies { refs: BodyRef[]; layout: string; kills: number[][] }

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
  /** The cover's field of the live map (none: no cover read yet), what the groups' ways read the trees' cover by. */
  field: () => CoverField | null = () => null;
  private navKept: { land: Land; nav: WalkNav } | null = null;
  private keys: KeyBook | null = null;
  /** How many frames of takers came: what waits for the next frame (`Bodies`) tells it by this. */
  frames = 0;
  /** What `prepare` decided to draw: its rectangle of the screen (x, y, w, h px), the bindings of its draw (none: no animal
   * is drawn) and its instances. */
  private rect: number[] | null = null;
  private binds: Draw['binds'] = {};
  private instances = 0;
  /** The rate the layer is drawn at while some body is in view, a second (`moving`). */
  private hz = REDRAW_HZ[0];
  /** Whether some animal in the last view is long enough to be drawn (`SINGLE_FROM_PX`) and the draw holds its squares. */
  shows = false;
  /** Whether a square in sight has ground not read yet: its animals wait, and the draw is tried again (`READ_RETRY_MS`). */
  private reading = false;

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
  }

  /** The timetable of the groups of the takers now, over the ground the page holds, made at the real time `nowS` (none while no
   * takers are held). */
  walk(nowS: number): Timetable | null {
    const w = this.world, land = this.land;
    if (!w || !land || !this.source) return null;
    const m = w.meta;
    return timetableFor(this.source, this.before, this.after, m.w, m.herds!.slots, Math.round(m.frames[0].year * YEAR_MONTHS), m.cell_m, this.nav(land), nowS);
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
    return { x0, y0, x1, y1, mpp, seen: d, whole, into: at.map((v, i) => v - whole[i] * site), span, moment: between.live(), detail: groundDetail(gpu) };
  }

  /** The animals' uniforms (lib/herd_marks.wgsl `Herds`) for view `v`, the keys played at `keyS` s from their epoch. */
  uniforms(v: HerdView, keyS = 0): Uniforms {
    const m = this.world!.meta;
    return new Uniforms(HEAD_VEC4S).vec4(v.into[0], v.into[1], v.mpp / v.seen, v.mpp / v.seen).ivec4(v.whole[0], v.whole[1], m.w, m.h)
      .vec4(m.cell_m, SITES_SIDE, this.land!.slopeRead(), ANIMAL_ALPHA).vec4(v.moment.share, keyS, v.moment.realS, v.detail.w > 1 ? 1 : 0);
  }

  /** The world's description (none while no takers are held). */
  meta(): World['meta'] | null { return this.world && this.source ? this.world.meta : null; }

  /** The cell `id` of the latest frame of takers (none: it holds none). */
  cellOf(id: number): TakerCell | undefined { return this.after.cells.find(c => c.cell === id); }

  /** The groups of the squares `span` (west, east, north, south) and a margin, those whose bodies are drawn (`least` m long at
   * least) and stand within the rectangle `view` (m from the map's corner: west, north, east, south) or reach it at real time `t`,
   * from the north. */
  private groupsIn(table: Timetable, span: number[], view: number[], least: number, t: number): WalkGroup[] {
    const m = this.world!.meta, out: { g: WalkGroup; y: number }[] = [];
    for (let sy = Math.max(span[2] - GROUP_MARGIN_SQUARES, 0); sy <= Math.min(span[3] + GROUP_MARGIN_SQUARES, m.h - 1); sy++) {
      for (let sx = Math.max(span[0] - GROUP_MARGIN_SQUARES, 0); sx <= Math.min(span[1] + GROUP_MARGIN_SQUARES, m.w - 1); sx++) {
        if (!table.readable(sx, sy)) this.reading = true;
        for (const g of table.groupsIn(sx, sy, true)) {
          if (g.spec.adultM < least) continue;
          const roam = g.spec.range * HOME_ROAM_REACH + g.reachM;
          if (g.home[0] + roam < view[0] || g.home[0] - roam > view[2] || g.home[1] + roam < view[1] || g.home[1] - roam > view[3]) continue;
          const [x, y] = g.middleAt(t), reach = g.reachM + SHADOW_REACH * g.spec.adultM;
          if (x + reach < view[0] || x - reach > view[2] || y + reach < view[1] || y - reach > view[3]) continue;
          out.push({ g, y: g.home[1] });
        }
      }
    }
    return out.sort((a, b) => a.y - b.y).map(o => o.g);
  }

  /** The bodies of `groups` at real time `t` (those that show, and the kills' two), the name of that layout of rows and the kills'
   * words (their prey's and hunter's rows, and a draw of their own): a kill is drawn only where both its bodies are in view. */
  private bodiesOf(table: Timetable, groups: WalkGroup[], t: number): Bodies {
    const byGroup = new Map<string, WalkGroup>(), sizeOf = new Map<string, number>(), place = (sx: number, sy: number, row: number, rank: number) => `${sx}:${sy}:${row}:${rank}`;
    for (const g of groups) { byGroup.set(`${g.spec.sx}:${g.spec.sy}:${g.slot}:${g.spec.index}`, g); sizeOf.set(`${g.spec.sx}:${g.spec.sy}:${g.slot}`, g.spec.size); }
    const inView = (sx: number, sy: number, row: number, rank: number) => byGroup.has(`${sx}:${sy}:${row}:${Math.floor(rank / (sizeOf.get(`${sx}:${sy}:${row}`) ?? Infinity))}`);
    const scenes = table.table.kills.filter(k => inView(k.sx, k.sy, k.preyRow, k.preyRank) && inView(k.sx, k.sy, k.hunterRow, k.hunterRank));
    const sceneOf = new Set(scenes.flatMap(k => [place(k.sx, k.sy, k.preyRow, k.preyRank), place(k.sx, k.sy, k.hunterRow, k.hunterRank)]));
    const refs: BodyRef[] = [], rows = new Map<string, number>();
    for (const g of groups) {
      for (let rank = g.ranks[0]; rank < g.ranks[0] + g.census.most; rank++) {
        const scene = sceneOf.has(place(g.spec.sx, g.spec.sy, g.slot, rank));
        if (!scene && !g.visible(rank, t)) continue;
        rows.set(place(g.spec.sx, g.spec.sy, g.slot, rank), refs.length);
        refs.push({ group: g, rank, scene });
      }
    }
    const layout = groups.map(g => `${g.id}.${g.census.revision}.${g.changing(t) ? 1 : 0}`).join(',') + '|' + [...sceneOf].join(',');
    return { refs, layout, kills: scenes.map(k => [rows.get(place(k.sx, k.sy, k.preyRow, k.preyRank))!, rows.get(place(k.sx, k.sy, k.hunterRow, k.hunterRank))!, lowbias(k.sx, k.sy, 70 + k.preyRank) & 0x7fffffff, 0]) };
  }

  /** Decide the draw of the animals over a map whose corner is at (ox, oy) and whose square takes `s` css px, on a screen of `d`
   * px a css px, in a view `w` x `h` css px (the frame `f`). */
  prepare(f: LiveFrame): void {
    const { gpu, ox, oy, s, w: W, h: H } = f;
    this.rect = null;
    this.shows = false;
    this.reading = false;
    const w = this.world, laws = this.land?.lawBinds(gpu), v = w && laws && this.source ? this.view(f) : null;
    if (!w || !laws || !v) return;
    const m = w.meta;
    if (v.mpp / v.seen > SHOWN_FAR_M) return;
    // Takers stand in view: some cell that holds them meets the squares in sight.
    const [west, north, east, south] = [-ox / s, -oy / s, (W - ox) / s, (H - oy) / s];
    if (baked() <= 0) return;
    const t = v.moment.ms / 1000, table = this.walk(t);
    if (!table) return;
    const least = SINGLE_FROM_PX * v.mpp / v.seen;
    if (!bodiesShown()) return;
    const groups = this.groupsIn(table, v.span, [west, north, east, south].map(x => x * m.cell_m), least, t);
    this.shows = groups.length > 0;
    for (const g of groups) g.census.settle(t, between.length() / 1000, !between.running());
    if (!this.shows) return;
    const body = this.bodiesOf(table, groups, t), keys = this.keys ??= new KeyBook(gpu);
    const count = keys.update(body.refs, body.layout, t);
    const kills = new Uniforms(KILL_VEC4S);
    new Uint32Array(kills.buffer).set([body.kills.length, count], 0);
    body.kills.forEach((k, i) => new Uint32Array(kills.buffer, 16 * (1 + i)).set(k));
    this.hz = Math.min(REDRAW_HZ[1], Math.max(REDRAW_HZ[0], keys.fastestMs / (v.mpp / v.seen) / PIXELS_A_DRAW));
    // (Their programs are made in their turn; the frames go on meanwhile, and they draw once they are.)
    const missing = notMade(gpu, ['members']);
    f.waiting.push(...missing);
    if (missing.length) return;
    this.rect = [v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0];
    this.binds = { ...laws, ...f.depth, 3: this.uniforms(v, t - keys.epochS).buffer, 5: kills.buffer, 20: v.detail, 21: 'tile', [KEYS_BINDING]: keys.texture };
    this.instances = count + 2 * body.kills.length;
  }

  /** Draw the animals in `p`, as `prepare` decided, each in a quad of its own. */
  draw(p: Pass): void {
    if (this.rect && this.instances > 0) p.draw('members', { rect: this.rect, binds: this.binds, instances: this.instances }, true);
  }

  /** Whether a square in sight has ground not read yet (the animals there are not drawn). */
  unread(): boolean { return this.reading; }

  /** The period, ms, at which the animals are drawn anew while some are in view: as often as the fastest needs to move a pixel at a
   * time (map.ts `ticks`). */
  moving(): number | null { return this.shows ? 1000 / this.hz : this.reading ? READ_RETRY_MS : null; }
}
