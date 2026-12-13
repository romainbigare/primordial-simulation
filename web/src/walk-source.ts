// The animals of the live map (handover 10.4), as a source of the sprite layer (live-source.ts) and the page's host of that layer (sprite-layer.ts `SpriteHost`): the takers of each square as
// the core's frames bring them (herds.ts), and what the page needs of them to draw them: the groups of their timetable (walk-timetable.ts) that are in view, made and planned a frame at a
// time, the kills' scenes (walk-chases.ts), the view of the frame (`frame`) and the bodies of the groups (`list`, `keyOf`). The layer draws the bodies as sprites of real animals
// (web/textures/bake/animals.cjs) seen as the plants are, that walk and graze in their shadows, behind the crowns south of them and in front of those north (the picture's trees,
// live-pass.ts), over the slow picture from the page's own clock (between.ts `live`), never faded in over another picture. Where each body stands is a function of the page's real
// clock alone: the groups' timetable says where each goes, in motion keys of constant velocity (walk-types.ts) that the GPU plays; the world's time only says who exists (a member that is
// born or dies fades in or out in place, walk-group.ts). A body that a kill's scene holds is listed by the chase source (source-chase.ts). At a gear above real time the bodies fade out and
// none is drawn (animal-view.ts: lines and signs show the herds instead); they fade back in at their places of the real clock.
import { between } from './between';
import { World, YEAR_MONTHS } from './data';
import { groundDetail } from './detail';
import type { AnimalStore } from './animal-store';
import type { LiveFrame, LiveNeed } from './live-pass';
import type { Land } from './land';
import { SlotTable, TakerCell, Takers, readTakers } from './herds';
import type { CoverField } from './canopy';
import { baked } from './animal-form';
import { HERD_SLOTS, SHADOW_REACH } from './layout';
import { HerdView, herdView } from './herd-view';
import { CHANGE_HZ, LiveBox, LiveItem, LiveSource, addItem } from './live-source';
import type { Lod } from './live-lod';
import type { SpriteHost, SpriteView } from './sprite-layer';
import { packMotion } from './sprite-keys';
import { WalkNav } from './walk/walk-nav';
import { navOf } from './walk/walk-nav-of';
import { Timetable, Timetables } from './walk/walk-timetable';
import { placeOf } from './walk/walk-chase';
import type { TrailBook } from './trail-book';
import type { WayIndex } from './way-index';
import type { Way } from './ways';
import type { Chases } from './walk/walk-chases';
import type { WalkGroup } from './walk/walk-group';
import type { AnimalView } from './animal-view';
import { NAV_TILES } from './ground';

/** The period, ms, at which the draw is tried again while the ground of a square in sight is not read. */
const READ_RETRY_MS = 250;
/** A frame makes groups (walk-timetable.ts `startFrame`) for no more than this long, ms, and the draw is tried again this soon, ms,
 * while some are left to make: a dense square's groups come over a few frames and no frame stops for them. */
const GROUP_BUILD_MS = 12, BUILD_RETRY_MS = 20;
/** A frame plans groups' bouts (walk-group.ts `settle`) for no more than this long, ms: the groups that have no plan wait for the frames after. */
const PLAN_MS = 8;
/** The squares about the view whose groups are made ahead, so a pan finds them ready (where their ground is kept with the view's). */
const GROUP_MARGIN_SQUARES = 1;
/** A group's middle stays within this many of its range radii of its home (a leg is straight and inside the range, walk-group.ts), so a
 * group whose home is farther off the view than that is left out without working out where it is. */
const HOME_ROAM_REACH = 1.5;
/** The animals' sprites are asked for (animal-store.ts `seen`) while an animal stands within this many widths and heights of the view
 * past each of its edges: one that walks in finds them loaded. */
export const ANIMALS_NEAR_VIEWS = 1;
/** The bodies of one group have ids this far apart at least: a group's id times this, plus the body's place in the group. */
const GROUP_IDS = 4096;

/** No group. */
const NO_GROUPS: WalkGroup[] = [];

export type { HerdView };

/** What the walk source reads of the page, made with it: the kills' scenes, the trails' book and the animal view the animals are drawn by (other layers read them too), the ways
 * between squares, the animals' sprites, the live map whose ground the animals stand on (none: a tape's map, no animal drawn) and the cover's field of it (none: no cover read yet), what
 * the groups' ways read the trees' cover by. */
export interface WalkWiring {
  chases: Chases; trails: TrailBook; look: AnimalView; ways: WayIndex; animals: AnimalStore;
  land: () => Land | null; field: () => CoverField | null;
}

export class WalkSource implements LiveSource, SpriteHost {
  readonly chases: Chases;
  readonly landOf: () => Land | null;
  private readonly trails: TrailBook;
  private readonly look: AnimalView;
  private readonly ways: WayIndex;
  private readonly animals: AnimalStore;
  private readonly fieldOf: () => CoverField | null;
  private world: World | null = null;
  private readonly tables = new Timetables();
  /** The takers of the frame before and of the frame now, as the core sent them: the buffer of the frame now, to tell a
   * new one by. */
  private before: TakerCell[] | null = null;
  private after: Takers = { cells: [], flows: [], kills: [] };
  private taken: Uint8Array | null = null;
  private navKept: { land: Land; nav: WalkNav } | null = null;
  /** How many frames of takers came: what waits for the next frame (source-slain.ts) tells it by this. */
  frames = 0;
  /** The view of the last frame (none: nothing was drawn). */
  last: SpriteView | null = null;
  /** Whether the last frame is of a view that is a layer's (no bodies of edits). */
  layerView = false;
  /** Grows when the groups in view, their censuses or the scenes change: the layer lists the bodies again then. */
  version = 0;
  /** The groups in view at the last frame, and the copy of them the list is made from (`track`). */
  private groups: WalkGroup[] = NO_GROUPS;
  private listed: WalkGroup[] | null = null;
  private readonly byId = new Map<number, WalkGroup>();
  private signature = NaN;
  private scenes = '';
  /** Whether a square in sight has ground not read yet: its animals wait, and the draw is tried again (`READ_RETRY_MS`). */
  private reading = false;
  /** Whether a square the view covers has ground not read yet, in a view of few enough squares for the walk's tiles to hold them all
   * (`NAV_TILES`): the picture is not whole while it does. */
  private holding = false;
  /** Whether a square in view has groups still to make (`Timetable.building`), or groups near the view still to plan (`WalkGroup.settle`). */
  private building = false;
  private planning = false;
  /** Whether the bodies are fading out or in (animal-view.ts) at the last frame. */
  private fading = false;
  /** The metres a pixel of the screen takes at the last frame, and the table of slots the kinds of the world were last listed from (`AnimalStore.world`). */
  private metres = 1;
  private tableListed: SlotTable | null = null;
  /** The groups `groupsIn` found. */
  private readonly found: WalkGroup[] = [];
  private readonly sight: SpriteView = { herd: null as unknown as HerdView, laws: {}, meta: { w: 0, h: 0, cell_m: 0 }, slope: 1, alpha: 1, nowS: 0, worldS: 0, box: [0, 0, 0, 0] };
  /** What the page wants of the sprite layer at the last frame (`need`). */
  private readonly wanted: LiveNeed = { moves: false, nextMs: Infinity };

  constructor(w: WalkWiring) {
    this.chases = w.chases; this.trails = w.trails; this.look = w.look; this.ways = w.ways; this.animals = w.animals;
    this.landOf = w.land; this.fieldOf = w.field;
  }

  /** The takers `takers` (view/src/herds.rs; the same buffer while they did not change) of world `w` at its frame, or none
   * (another view than the earth's, or a tape). */
  set(w: World | null, takers: Uint8Array | null, ways: Way[]): void {
    this.ways.use(ways);
    if (!w || !takers) { this.world = null; this.taken = null; this.before = null; this.after = { cells: [], flows: [], kills: [] }; return; }
    if (w !== this.world) { this.world = w; this.taken = null; this.before = null; this.after = { cells: [], flows: [], kills: [] }; }
    if (takers === this.taken) return;
    this.before = this.taken ? this.after.cells : null;
    this.after = readTakers(takers);
    this.taken = takers;
    this.frames++;
  }

  /** The timetable of the groups of the takers now, over the ground the page holds, made at the real time `nowS` (none while no
   * takers are held). */
  walk(nowS: number): Timetable | null {
    const w = this.world, land = this.landOf();
    if (!w || !land || !this.taken) return null;
    const m = w.meta;
    const table = this.tables.of(this.taken, this.before, this.after, m.w, HERD_SLOTS, Math.round(m.frames[0].year * YEAR_MONTHS), m.cell_m, this.nav(land), nowS, this.ways, PLAN_MS);
    this.trails.use(table);
    return table;
  }

  /** The ground the groups walk over (walk-nav.ts), one for each land. */
  private nav(land: Land): WalkNav {
    if (this.navKept?.land !== land) {
      this.navKept = { land, nav: navOf(land, this.fieldOf) };
    }
    return this.navKept.nav;
  }

  /** Where the draw lies on the map for the frame `f` (`herdView`); none where the map is not in view or holds no ground. */
  private view(f: LiveFrame): HerdView | null {
    const w = this.world, land = this.landOf();
    if (!w || !land?.lawBinds(f.gpu, land.screen, between.now())) return null;
    return herdView(f, w.meta, groundDetail(f.gpu), this.animals.texture(f.gpu), this.animals.lookup(f.gpu));
  }

  /** The world's description (none while no takers are held). */
  meta(): World['meta'] | null { return this.world && this.taken ? this.world.meta : null; }

  /** The cell `id` of the latest frame of takers (none: it holds none). */
  cellOf(id: number): TakerCell | undefined { return this.after.cells.find(c => c.cell === id); }

  /** The groups of the squares `span` (west, east, north, south) and a margin, those whose bodies are drawn (`least` m long at
   * least) and stand within the rectangle `view` (m from the map's corner: west, north, east, south) or reach it at real time `t`. */
  private groupsIn(table: Timetable, span: number[], view: number[], least: number, t: number): WalkGroup[] {
    const m = this.world!.meta, out = this.found;
    out.length = 0;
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
          if (x + reach >= view[0] - wide && x - reach <= view[2] + wide && y + reach >= view[1] - high && y - reach <= view[3] + high) this.animals.seen(g.spec.animal, g.spec.adultM, false, this.metres);
          if (x + reach < view[0] || x - reach > view[2] || y + reach < view[1] || y - reach > view[3]) continue;
          out.push(g);
        }
      }
    }
    return out;
  }

  /** The view of the frame `f` and the groups in it: the groups' timetable made and planned as far as the frame has time for, the kills' scenes
   * considered. None where nothing is drawn: no taker held, the map not in view, the bodies too far or faded out. */
  frame(f: LiveFrame): SpriteView | null {
    this.last = null;
    this.fading = false;
    this.reading = false;
    this.holding = false;
    this.building = false;
    this.planning = false;
    this.layerView = f.layerView;
    this.groups = NO_GROUPS;
    const w = this.world, land = this.landOf(), laws = land?.lawBinds(f.gpu, land.screen, between.now()), v = w && laws && this.taken ? this.view(f) : null;
    if (!w || !land || !laws || !v) return null;
    const m = w.meta;
    this.metres = f.lod.mpp;
    if (!f.lod.bodies || baked() <= 0) return null;
    const t = f.moment.ms / 1000, alpha = this.look.at(t).bodies;
    this.fading = this.look.moving(t);
    if (alpha <= 0) return null;
    const table = this.walk(t);
    if (!table) return null;
    table.startFrame(GROUP_BUILD_MS);
    // The part of the map in view, m from its corner: west, north, east, south.
    const { ox, oy, s, w: W, h: H } = f, box = this.sight.box;
    box[0] = (-ox / s) * m.cell_m; box[1] = (-oy / s) * m.cell_m; box[2] = ((W - ox) / s) * m.cell_m; box[3] = ((H - oy) / s) * m.cell_m;
    const groups = this.groupsIn(table, v.span, box, f.lod.bodyLeastM, t);
    this.listWorld(table.table);
    for (const g of groups) g.census.settle(t, between.length() / 1000, !between.running());
    this.building = table.building || this.planning;
    if (groups.length > 0 || this.chases.any()) {
      if (!this.look.fast) this.chases.consider(table, groups, this.nav(land), t);
      this.groups = groups;
    }
    this.track(t);
    const out = this.sight;
    out.herd = v; out.laws = laws; out.meta = m; out.slope = land.slopeRead(land.screen.depth); out.alpha = alpha; out.nowS = t; out.worldS = f.moment.worldS;
    return this.last = out;
  }

  /** The animals the kinds of the world are drawn as, told to the store (animal-store.ts: their smallest size stays loaded) when the table of slots is a new one. */
  private listWorld(table: SlotTable): void {
    if (table === this.tableListed) return;
    this.tableListed = table;
    const ents = new Set<number>();
    for (const s of table.slots) if (s.was + s.is > 0) { ents.add(s.first); if (s.share < 1) ents.add(s.second); }
    this.animals.world([...ents]);
  }

  /** Take the groups of the frame at real time `t`; the version moves on where the bodies they hold may differ from the last frame's. */
  private track(t: number): void {
    const groups = this.groups;
    let word = groups.length;
    for (const g of groups) word = Math.imul(word, 31) + (g.id % 2147483647) + Math.imul(g.census.revision, 7) + (g.fading(t) ? 1 : 0) | 0;
    const scenes = this.chases.any() ? this.chases.layout() : '';
    if (word === this.signature && scenes === this.scenes) return;
    this.signature = word;
    this.scenes = scenes;
    this.listed = groups.slice();
    this.version++;
  }

  /** Whether a square in sight has ground not read yet (the animals there are not drawn). */
  unread(): boolean { return this.holding || this.building; }

  /** What the page wants of the bodies though none moves: they move while they fade out or in, and the ground is looked at again while it is read and groups are made. */
  need(): LiveNeed {
    const need = this.wanted;
    need.moves = this.fading;
    const retry = this.reading ? READ_RETRY_MS : Infinity;
    need.nextMs = this.building ? Math.min(retry, BUILD_RETRY_MS) : retry;
    return need;
  }

  list(_box: LiveBox, lod: Lod, nowS: number, out: LiveItem[]): void {
    this.byId.clear();
    const held = this.chases.any();
    for (const g of this.listed ?? []) {
      this.byId.set(g.id, g);
      const sizePx = g.spec.adultM / lod.mpp;
      for (let rank = g.ranks[0]; rank < g.ranks[0] + g.census.most && rank - g.ranks[0] < GROUP_IDS; rank++) {
        if ((held && this.chases.holds(placeOf(g, rank))) || !g.visible(rank, nowS)) continue;
        addItem(out, g.id * GROUP_IDS + (rank - g.ranks[0]), sizePx);
      }
    }
  }

  keyOf(id: number, nowS: number, out: Float32Array): number {
    const first = Math.floor(id / GROUP_IDS), g = this.byId.get(first), meta = this.meta();
    if (!g || !meta) { out.fill(0); return Infinity; }
    const rank = g.ranks[0] + (id - first * GROUP_IDS), due = packMotion(out, g.keyOf(rank, nowS), meta.cell_m, nowS);
    return g.changing(rank, nowS) ? Math.min(due, nowS + 1 / CHANGE_HZ) : due;
  }
}
