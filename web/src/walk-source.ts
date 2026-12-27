// The animals of the live map (handover 10.4), as a source of the sprite layer (live-source.ts) and its host (sprite-layer.ts `SpriteHost`): the takers of each square as the core's frames
// bring them (herds.ts, herd-cells.ts), the groups of their timetable (walk-timetable.ts) in view, planned a frame at a time, the kills' scenes (walk-chases.ts), and the bodies of the groups (`list`,
// `keyOf`). Where each body stands is a function of the page's real clock alone: the timetable says where each goes, in motion keys of constant velocity (walk-types.ts) that the GPU plays; the
// world's time only says who exists (a member that is born or dies fades in or out in place, walk-group.ts). A body a kill's scene holds is listed by the chase source (source-chase.ts). At a
// gear above real time the bodies fade out (animal-view.ts: lines and signs show the herds instead) and back in at their places of the real clock.
import { between } from './between';
import { inFrame } from './cost';
import { World, YEAR_MONTHS } from './data';
import { groundDetail } from './detail';
import type { AnimalStore } from './animal-store';
import { AnimalWakes, WAKE_FAR_M, WakeKind, type WakePlace } from './animal-wakes';
import type { Draw } from './gpu';
import { drinkingAt, mouthPoint, wadingAt } from './walk/walk-observe';
import type { LiveFrame, LiveNeed } from './live-pass';
import type { Land } from './land';
import { Takers, bodiesPickOf, indexOf, members, recut } from './herds';
import { CellStore } from './herd-cells';
import type { CoverField } from './canopy';
import { baked } from './animal-form';
import { HERD_SLOTS, SHADOW_REACH } from './layout';
import { HerdView, herdView } from './herd-view';
import { CHANGE_HZ, LiveBox, LiveItem, LiveSource, addItem } from './live-source';
import type { Lod } from './live-lod';
import type { SpriteHost, SpriteView } from './sprite-layer';
import { packMotion } from './sprite-keys';
import type { Nav } from './walk/walk-types';
import { WalkNav } from './walk/walk-nav';
import { navOf } from './walk/walk-nav-of';
import { Timetable, Timetables } from './walk/walk-timetable';
import type { Box } from './walk/walk-homes';
import { placeOf } from './walk/walk-track';
import { planShare } from './walk/walk-budget';
import type { TrailBook } from './trail-book';
import type { WayIndex } from './way-index';
import type { Way } from './ways';
import type { Chases } from './walk/walk-chases';
import type { WalkGroup } from './walk/walk-group';
import type { AnimalView } from './animal-view';
import { NAV_TILES } from './ground';
import { Shape, Victim, standing, victimsIn } from './walk/walk-reach';
import type { V2 } from './walk/walk-types';

/** Moving bodies refresh their key at least this often so observed footfall follows long walks, s. */
const FOOTFALL_OBSERVE_S = 10;
/** Visible wakes read only elapsed motion at this cadence, s. */
const WAKE_OBSERVE_S = 0.5;
/** A little observed undergrowth is required for a grass disturbance. */
const WAKE_GROUND_COVER = 0.08;

/** The period, ms, at which the draw is tried again while the ground of a square in sight is not read. */
const READ_RETRY_MS = 250;
/** Where the frame's budget left groups unplanned (walk-budget.ts) the draw is tried again this soon, ms. */
const PLAN_RETRY_MS = 20;
/** The animals' sprites are asked for (animal-store.ts `seen`) while an animal stands within this many widths and heights of the view past its edges. */
export const ANIMALS_NEAR_VIEWS = 1;
/** The bodies of one group have ids this far apart at least: a group's id times this, plus the body's place in the group. */
const GROUP_IDS = 4096;

/** No group. */
const NO_GROUPS: WalkGroup[] = [];

export class WalkSource implements LiveSource, SpriteHost {
  /** Made with what it reads of the page: the kills' scenes, the trails' book and the animal view the animals are drawn by (other layers read them too), the ways between squares, the
   * animals' sprites, the live map whose ground the animals stand on (none: a tape's map, no animal drawn) and its cover's field (none: no cover read yet), what the groups' ways read the trees' cover by,
   * and whether a stroke of a tool is under way (the frame's walk work is less then). */
  constructor(
    readonly chases: Chases, private readonly trails: TrailBook, private readonly look: AnimalView, private readonly ways: WayIndex, private readonly animals: AnimalStore,
    readonly landOf: () => Land | null, private readonly fieldOf: () => CoverField | null, private readonly stroke: () => boolean,
  ) {}

  /** Short-lived interactions of visible bodies; no world state is changed. */
  readonly wakes = new AnimalWakes();
  /** The last frame's resident land bindings, for clipping effects against real water. */
  interactionLaws(): Draw['binds'] | null { return this.last?.laws ?? null; }

  private world: World | null = null;
  private readonly tables = new Timetables();
  /** The takers' frames of cells and the cells made of them (herd-cells.ts). */
  private readonly cells = new CellStore();
  /** The list of takers last taken, to tell a new one by. */
  private taken: Takers | null = null;
  private navKept: { land: Land; nav: WalkNav } | null = null;
  /** The view of the last frame (none: nothing was drawn). */
  last: SpriteView | null = null;
  /** Whether the last frame is of a view that is a layer's (no bodies of edits). */
  layerView = false;
  /** Grows when the groups in view, their censuses or the scenes change: the layer lists the bodies again then. */
  version = 0;
  /** The groups in view at the last frame that changed the list (`track`), and by id. */
  private listed: WalkGroup[] | null = null;
  private readonly byId = new Map<number, WalkGroup>();
  private signature = NaN;
  private scenes = 0;
  /** Whether a square in sight has ground not read yet: its animals wait, and the draw is tried again (`READ_RETRY_MS`). */
  private reading = false;
  /** Whether a square the view covers has ground not read yet, in a view of few enough squares to hold all the walk's tiles (`NAV_TILES`): the picture is not whole then. */
  private holding = false;
  /** Whether groups near the view are still to plan (`WalkGroup.settle`). */
  private planning = false;
  /** Whether the bodies are fading out or in (animal-view.ts) at the last frame. */
  private fading = false;
  /** The metres a pixel of the screen takes at the last frame, and the list the kinds of the world were last listed from (`AnimalStore.world`). */
  private metres = 1;
  private kindsListed: Takers | null = null;
  /** The groups `groupsIn` found. */
  private readonly found: WalkGroup[] = [];
  private readonly sight: SpriteView = { herd: null as unknown as HerdView, laws: {}, meta: { w: 0, h: 0, cell_m: 0 }, slope: 1, alpha: 1, nowS: 0, worldS: 0, box: [0, 0, 0, 0] };
  /** What the page wants of the sprite layer at the last frame (`need`). */
  private readonly wanted: LiveNeed = { moves: false, nextMs: Infinity };

  /** How many frames of takers came: what waits for the next frame (source-slain.ts) tells it by this. */
  get frames(): number { return this.cells.received; }
  /** The takers `takers` (view/src/herds.rs; the same while they did not change) of world `w` at its frame, or none (another view
   * than the earth's, or a tape), and the ways `ways`. No cell is made here: the ones asked for are, when they are asked. */
  set(w: World | null, takers: Takers | null, ways: Way[]): void {
    this.ways.use(ways);
    if (w !== this.world || !takers) { this.forget(); this.world = takers ? w : null; }
    if (!w || !takers || takers === this.taken) return;
    this.taken = takers;
    const m = w.meta;
    this.cells.take(takers, Math.round(m.frames[0].year * YEAR_MONTHS), { w: m.w, h: m.h, cellM: m.cell_m, slots: HERD_SLOTS }, this.ways, between.now().ms / 1000);
  }

  /** The cells of the squares changed from `was` to `now` (cut as the ground rose, or put back by an undo): what is kept by cell
   * goes over to the cells now (herds.ts `recut`). The groups are kept by square, so the animals walk on. */
  recut(was: Uint32Array, now: Uint32Array): void {
    if (!this.world) return;
    const cells = recut(was, now, this.world.meta.w);
    this.cells.recut(cells);
    this.taken = this.taken && cells.list(this.taken);
    this.kindsListed = this.kindsListed && cells.list(this.kindsListed);
  }

  /** All that was held is let go (another world, or none). */
  forget(): void {
    this.wakes.reset();
    this.chases.clear();
    this.tables.clear();
    this.cells.clear();
    this.taken = null;
    this.kindsListed = null;
  }

  /** The timetable of the groups of the takers now, over the ground the page holds, asked at the real time `nowS` (none while no
   * takers are held). */
  walk(nowS: number): Timetable | null {
    const land = this.landOf(), cells = this.cells.latest;
    if (!this.world || !land || !cells) return null;
    const table = inFrame('walk table', () => this.tables.of(cells, this.nav(land), nowS, () => planShare(this.stroke())));
    this.trails.use(table);
    return table;
  }

  /** The kills' stories the walk plays (a hunt asked for is told by them, walk-seek.ts). */
  get stories(): Chases { return this.chases; }

  /** The ground the groups walk over now (none while there is no land). */
  ground(): Nav | null { const land = this.landOf(); return land && this.nav(land); }

  /** The ground the groups walk over (walk-nav.ts), one for each land. */
  private nav(land: Land): WalkNav {
    if (this.navKept?.land !== land) {
      this.navKept = { land, nav: navOf(land, this.fieldOf) };
    }
    return this.navKept.nav;
  }

  /** The world's description (none while no takers are held). */
  meta(): World['meta'] | null { return this.world && this.taken ? this.world.meta : null; }

  /** The members drawn inside `shape` (an oriented rectangle with rounded ends, m from the map's corner) at real time `tS`, as the core names them: what a tool
   * hits is what the page draws there, whatever the world's counts say. None where no group is in view. */
  reach(shape: Shape, tS: number): Victim[] {
    const table = this.walk(tS);
    return table ? victimsIn(shape, this.listed ?? [], table.cells, this.chases, tS) : [];
  }

  /** The members `victims` (`reach` gave them) are dead from real time `tS`, at once: each is gone, its rank a hole that stays in its slot's ranks
   * (walk-holes.ts) and is closed when the frame of takers that carries the world's new count comes, with no birth drawn for it. Each stands in no scene. `stroke`: the stroke
   * that kills them (`unslay`, and the bodies' `Body.stroke`). */
  slay(victims: Victim[], tS: number, stroke: number): void {
    const table = this.walk(tS);
    if (!table) return;
    for (const { group, rank } of table.slay(victims, tS, stroke)) this.chases.release(group, rank);
    this.version++;
  }

  /** The members stroke `stroke` named dead (`slay`) are alive again (it was undone): their holes go, and the groups forget their names. */
  unslay(stroke: number): void {
    const gone = this.cells.holes.undo(stroke);
    if (gone.length) { this.walk(this.last?.nowS ?? 0)?.unname(gone); this.version++; }
  }

  /** The members within `radiusM` m of `at` (m from the map's corner) run away from it from real time `tS` for a few seconds, then stand and watch and
   * walk back to their timetable (the chase's flee, walk-chases.ts); the members `spared` (named dead by a tool, `slay`) do not run. */
  flee(at: V2, radiusM: number, tS: number, spared: readonly Victim[]): void {
    const table = this.walk(tS), land = this.landOf();
    if (!table || !land) return;
    const named = (g: WalkGroup, rank: number) => spared.some(v => v.sx === g.spec.sx && v.sy === g.spec.sy && v.rank === rank && table.cells.square(g.square).some(s => s.row === g.slot && s.cell === v.cell && s.slot === v.group % HERD_SLOTS && s.root === v.root));
    const runners = [...standing(this.listed ?? [], at, radiusM, this.chases, tS)].filter(r => !named(r.g, r.rank)).sort((a, b) => Math.hypot(a.x - at[0], a.y - at[1]) - Math.hypot(b.x - at[0], b.y - at[1]));
    const sprint = (g: WalkGroup) => table.cells.square(g.square).find(s => s.row === g.slot)?.sprintMs ?? 0;
    this.chases.flee(runners.map(r => ({ group: r.g, rank: r.rank, sprintMs: sprint(r.g) })).filter(p => p.sprintMs > 0), at, tS, this.nav(land));
    this.version++;
  }

  /** The groups whose bodies are drawn (`least` m long at least) and stand within the rectangle `view` (m from the map's corner: west,
   * north, east, south) or reach it at real time `t`, of the squares `span` of the view (west, east, north, south) and about it. */
  private groupsIn(table: Timetable, span: number[], view: Box, lod: Lod, t: number): WalkGroup[] {
    const out = this.found;
    out.length = 0;
    const candidates = table.look(view, lod.bodyLeastM, lod.bodiesMost, NAV_TILES);
    for (const at of table.waiting) {
      const sx = at % table.w, sy = Math.floor(at / table.w);
      this.reading = true;
      if (sx >= span[0] && sx <= span[1] && sy >= span[2] && sy <= span[3] && (span[1] - span[0] + 1) * (span[3] - span[2] + 1) <= NAV_TILES) this.holding = true;
    }
    // The groups that walk already are planned before those new to the view (walk-budget.ts).
    for (const g of [...candidates.filter(g => g.walked), ...candidates.filter(g => !g.walked)]) {
      if (g.spec.adultM < lod.bodyLeastM) continue;
      const roam = g.roamM, [hx, hy] = g.home;
      if (hx + roam < view[0] || hx - roam > view[2] || hy + roam < view[1] || hy - roam > view[3]) continue;
      if (!g.settle(t)) { this.planning = true; continue; }
      // (A group that cannot leave the view is in it wherever its middle is.)
      const inside = hx - roam >= view[0] && hx + roam <= view[2] && hy - roam >= view[1] && hy + roam <= view[3];
      if (inside || this.reaches(g, view, t)) out.push(g);
      if (inside) this.animals.seen(g.spec.animal, g.spec.adultM, false, this.metres);
    }
    return out;
  }

  /** Whether the bodies of group `g` reach `view` at `t`; its animal is asked for (animal-store.ts `seen`) where it stands near it. */
  private reaches(g: WalkGroup, view: Box, t: number): boolean {
    const [x, y] = g.middleAt(t), reach = g.reachM + SHADOW_REACH * g.spec.adultM;
    const wide = (view[2] - view[0]) * ANIMALS_NEAR_VIEWS, high = (view[3] - view[1]) * ANIMALS_NEAR_VIEWS;
    if (x + reach >= view[0] - wide && x - reach <= view[2] + wide && y + reach >= view[1] - high && y - reach <= view[3] + high) this.animals.seen(g.spec.animal, g.spec.adultM, false, this.metres);
    return x + reach >= view[0] && x - reach <= view[2] && y + reach >= view[1] && y - reach <= view[3];
  }

  /** The view of the frame `f` and the groups in it: the groups' timetable planned as far as the frame has time for, the kills' scenes
   * considered. None where nothing is drawn: no taker held, the map not in view, the bodies too far or faded out. */
  frame(f: LiveFrame): SpriteView | null {
    this.last = null;
    this.fading = false;
    this.reading = false;
    this.holding = false;
    this.planning = false;
    this.layerView = f.layerView;
    const w = this.world, land = this.landOf(), laws = land?.lawBinds(f.gpu, land.screen, between.ground());
    if (!w || !land || !laws || !this.taken) { this.wakes.clear(); return null; }
    const sprites = this.animals.texture(f.gpu), cells = this.animals.lookup(f.gpu), v = sprites && cells && herdView(f, w.meta, groundDetail(f.gpu), sprites, cells);
    if (!v) { this.wakes.clear(); return null; }
    const m = w.meta;
    this.metres = f.lod.mpp;
    if (!f.lod.bodies || baked() <= 0) { this.wakes.clear(); return null; }
    const t = f.moment.ms / 1000, alpha = this.look.at(t).bodies;
    this.fading = this.look.moving(t);
    if (alpha <= 0) { this.wakes.clear(); return null; }
    const table = this.walk(t);
    if (!table) { this.wakes.clear(); return null; }
    // The part of the map in view, m from its corner: west, north, east, south.
    const { ox, oy, s, w: W, h: H } = f, box = this.sight.box;
    box[0] = (-ox / s) * m.cell_m; box[1] = (-oy / s) * m.cell_m; box[2] = ((W - ox) / s) * m.cell_m; box[3] = ((H - oy) / s) * m.cell_m;
    this.wakes.begin(t, box, f.lod.mpp <= WAKE_FAR_M && !f.layerView && !this.look.fast && (typeof document === 'undefined' || !document.hidden));
    // The frame's walk work in its order (walk-budget.ts): the ways home of the scenes, the groups' plans, a new scene.
    inFrame('walk home', () => this.chases.serve(table.budget, t));
    const groups = this.groupsIn(table, v.span, box, f.lod, t);
    this.listWorld(this.taken);
    for (const g of groups) g.census.settle(t, between.length() / 1000, !between.running());
    const shown = groups.length > 0 || this.chases.any();
    if (shown && !this.look.fast) inFrame('walk kills', () => this.chases.consider(table, groups, this.nav(land), t, [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2]));
    this.track(shown ? groups : NO_GROUPS, t);
    const out = this.sight;
    out.herd = v; out.laws = laws; out.meta = m; out.slope = land.slopeRead(land.screen.depth); out.alpha = alpha; out.nowS = t; out.worldS = f.moment.worldS;
    return this.last = out;
  }

  /** The animals the kinds of the world are drawn as, told to the store (animal-store.ts: their smallest size stays loaded) when the list of takers is a new one. */
  private listWorld(takers: Takers): void {
    if (takers === this.kindsListed) return;
    this.kindsListed = takers;
    const ents = new Set<number>();
    for (const c of indexOf(takers).cells.values()) {
      for (const s of c.slots) {
        const pick = members(s) > 0 ? bodiesPickOf(s) : null;
        if (!pick) continue;
        ents.add(pick.first);
        if (pick.share < 1) ents.add(pick.second);
      }
    }
    this.animals.world([...ents]);
  }

  /** Take the groups of the frame at real time `t`; the version moves on where the bodies they hold may differ from the last frame's. */
  private track(groups: WalkGroup[], t: number): void {
    let word = groups.length;
    for (const g of groups) word = Math.imul(word, 31) + (g.id % 2147483647) + Math.imul(g.census.revision, 7) + (g.fading(t) ? 1 : 0) | 0;
    const scenes = this.chases.revision;
    if (word === this.signature && scenes === this.scenes) return;
    this.signature = word;
    this.scenes = scenes;
    this.listed = groups.slice();
    this.version++;
  }

  /** Whether a square in sight has ground not read yet (the animals there are not drawn). */
  unread(): boolean { return this.holding || this.planning; }

  /** How many groups of the walk exist (the debug log's). */
  get groupsHeld(): number { return this.tables.held; }

  /** What the page wants of the bodies though none moves: they move while they fade out or in, and the ground is looked at again while it is read and groups are planned. */
  need(): LiveNeed {
    const need = this.wanted;
    need.moves = this.fading;
    const retry = this.reading ? READ_RETRY_MS : Infinity;
    need.nextMs = this.planning ? Math.min(retry, PLAN_RETRY_MS) : retry;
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
    const rank = g.ranks[0] + (id - first * GROUP_IDS), key = g.keyOf(rank, nowS);
    this.trails.observe(id, key, nowS, meta.cell_m);
    const watch = this.wakes.accepts(key, nowS);
    if (watch) {
      const land = this.landOf();
      if (land) {
        const nav = this.nav(land);
        this.wakes.observe(id, key, nowS, (_id, x, y, previous, moving, ax, ay, at): WakePlace | null => {
          if (!moving) {
            if (!drinkingAt(g, previous, at)) return null;
            const [mx, my] = mouthPoint(previous, at), wet = nav.observeAt(mx, my);
            return wet && wet.depth > 0 ? { kind: WakeKind.Drink, x: mx, y: my, strength: previous.alpha } : null;
          }
          const ground = nav.observeAt(x, y);
          if (!ground) return null;
          if (ground.depth > 0) {
            if (!wadingAt(previous, { ...g.body, lengthM: previous.lengthM }, ground)) return null;
            const from = nav.observeAt(ax, ay);
            if (!from) return null;
            return { kind: from.depth <= 0 ? WakeKind.Crossing : WakeKind.Wading, x, y, strength: previous.alpha };
          }
          return ground.undergrowth !== null && ground.undergrowth >= WAKE_GROUND_COVER
            ? { kind: WakeKind.Grass, x, y, strength: Math.min(ground.undergrowth, 1) * previous.alpha }
            : { kind: WakeKind.Ground, x, y, strength: previous.alpha };
        });
      }
    }
    const due = packMotion(out, key, meta.cell_m, nowS);
    const observed = Math.hypot(...key.v) > 0 && key.alpha > 0 ? Math.min(due, nowS + FOOTFALL_OBSERVE_S) : due;
    // Poll the visible body only while it walks or is in an actual drinking interval.
    const wakeMoving = Math.hypot(...key.v) > 0;
    const wakeDrinking = watch && !wakeMoving && !!drinkingAt(g, key, nowS);
    const next = watch && (wakeMoving || wakeDrinking) ? Math.min(observed, nowS + WAKE_OBSERVE_S) : observed;
    return g.changing(rank, nowS) ? Math.min(next, nowS + 1 / CHANGE_HZ) : next;
  }
}
