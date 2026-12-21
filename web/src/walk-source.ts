// The animals of the live map (handover 10.4), as a source of the sprite layer (live-source.ts) and its host (sprite-layer.ts `SpriteHost`): the takers of each square as the core's frames
// bring them (herds.ts), the groups of their timetable (walk-timetable.ts) in view, made and planned a frame at a time, the kills' scenes (walk-chases.ts), and the bodies of the groups (`list`,
// `keyOf`). Where each body stands is a function of the page's real clock alone: the timetable says where each goes, in motion keys of constant velocity (walk-types.ts) that the GPU plays; the
// world's time only says who exists (a member that is born or dies fades in or out in place, walk-group.ts). A body a kill's scene holds is listed by the chase source (source-chase.ts). At a
// gear above real time the bodies fade out (animal-view.ts: lines and signs show the herds instead) and back in at their places of the real clock.
import { between } from './between';
import { World, YEAR_MONTHS } from './data';
import { groundDetail } from './detail';
import type { AnimalStore } from './animal-store';
import { AnimalWakes, WAKE_FAR_M, WakeKind, type WakePlace } from './animal-wakes';
import type { Draw } from './gpu';
import { drinkingAt, mouthPoint, wadingAt } from './walk/walk-observe';
import type { LiveFrame, LiveNeed } from './live-pass';
import type { Land } from './land';
import { SlotTable, TakerCell, Takers, readTakers, slotTable } from './herds';
import type { Steps } from './month-stage';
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
import { Holes } from './walk/walk-holes';
import { Shape, Victim, standing, victimsIn } from './walk/walk-reach';
import type { V2 } from './walk/walk-types';

/** Moving bodies refresh their key at least this often so observed footfall follows long walks, s. */
const FOOTFALL_OBSERVE_S = 10;
/** Visible wakes read only elapsed motion at this cadence, s. */
const WAKE_OBSERVE_S = 0.5;
/** The mouth must be over this much known water, m. */
const DRINK_DEPTH_M = 0.05;
/** A little observed undergrowth is required for a grass disturbance. */
const WAKE_GROUND_COVER = 0.08;

/** The period, ms, at which the draw is tried again while the ground of a square in sight is not read. */
const READ_RETRY_MS = 250;
/** A frame makes groups (walk-timetable.ts `startFrame`) for no more than this long, ms; the draw is tried again this soon, ms, while some are left to make. */
const GROUP_BUILD_MS = 12, BUILD_RETRY_MS = 20;
/** A frame plans groups' bouts (walk-group.ts `settle`) for no more than this long, ms: the groups that have no plan wait for the frames after. */
const PLAN_MS = 8;
/** The squares about the view whose groups are made ahead, so a pan finds them ready (where their ground is kept with the view's). */
const GROUP_MARGIN_SQUARES = 1;
/** A group's middle stays within this many of its range radii of its home (walk-group.ts), so a group whose home is farther off the view is left out unplaced. */
const HOME_ROAM_REACH = 1.5;
/** The animals' sprites are asked for (animal-store.ts `seen`) while an animal stands within this many widths and heights of the view past its edges. */
export const ANIMALS_NEAR_VIEWS = 1;
/** The bodies of one group have ids this far apart at least: a group's id times this, plus the body's place in the group. */
const GROUP_IDS = 4096;

/** No takers, no group. */
const NO_TAKERS: Takers = { cells: [], flows: [], kills: [] }, NO_GROUPS: WalkGroup[] = [];

export class WalkSource implements LiveSource, SpriteHost {
  /** Made with what it reads of the page: the kills' scenes, the trails' book and the animal view the animals are drawn by (other layers read them too), the ways between squares, the
   * animals' sprites, the live map whose ground the animals stand on (none: a tape's map, no animal drawn) and its cover's field (none: no cover read yet), what the groups' ways read the trees' cover by. */
  constructor(
    readonly chases: Chases, private readonly trails: TrailBook, private readonly look: AnimalView, private readonly ways: WayIndex, private readonly animals: AnimalStore,
    readonly landOf: () => Land | null, private readonly fieldOf: () => CoverField | null,
  ) {}

  /** Short-lived interactions of visible bodies; no world state is changed. */
  readonly wakes = new AnimalWakes();
  /** The last frame's resident land bindings, for clipping effects against real water. */
  interactionLaws(): Draw['binds'] | null { return this.last?.laws ?? null; }

  private world: World | null = null;
  private readonly tables = new Timetables();
  /** The members tools named dead (`slay`) that the world's count has not caught up with, and those it has (walk-holes.ts). */
  private readonly holes = new Holes(() => this.received);
  /** How many frames of takers the page has received (`steps` begins one): the clock the holes are told by, ahead of `frames`, which counts those it holds. */
  private received = 0;
  /** The takers of the frame now, as the core sent them, and their buffer, to tell a new one by. */
  private after = NO_TAKERS;
  private taken: Uint8Array | null = null;
  /** The slots of the takers now (`steps`), what the timetable is made from. */
  private slots: SlotTable | null = null;
  private navKept: { land: Land; nav: WalkNav } | null = null;
  /** How many frames of takers came: what waits for the next frame (source-slain.ts) tells it by this. */
  frames = 0;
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
  private scenes = '';
  /** Whether a square in sight has ground not read yet: its animals wait, and the draw is tried again (`READ_RETRY_MS`). */
  private reading = false;
  /** Whether a square the view covers has ground not read yet, in a view of few enough squares to hold all the walk's tiles (`NAV_TILES`): the picture is not whole then. */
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

  /** The slots of the takers `takers` of world `w` that the walk stands on (herds.ts `slotTable`), made in steps ahead of the frame, from the
   * ways `ways` of the frame; none where `set` finds the takers as they were (it takes what this returns). */
  *steps(w: World | null, takers: Uint8Array | null, ways: Way[]): Steps<SlotTable | null> {
    if (!w || !takers || (w === this.world && takers === this.taken)) return null;
    const m = w.meta, before = w === this.world && this.taken ? this.after.cells : null;
    return yield* slotTable(before, readTakers(takers), m.w, HERD_SLOTS, Math.round(m.frames[0].year * YEAR_MONTHS), m.cell_m, this.ways.apart(ways), this.holes, ++this.received);
  }

  /** The takers `takers` (view/src/herds.rs; the same buffer while they did not change) of world `w` at its frame, or none
   * (another view than the earth's, or a tape); `slots`: what `steps` made of them. */
  set(w: World | null, takers: Uint8Array | null, ways: Way[], slots: SlotTable | null): void {
    this.ways.use(ways);
    if (!w || !takers) { this.wakes.reset(); this.world = null; this.taken = null; this.after = NO_TAKERS; this.holes.clear(); return; }
    if (w !== this.world) { this.wakes.reset(); this.world = w; this.taken = null; this.after = NO_TAKERS; this.holes.clear(); }
    if (takers === this.taken) return;
    this.after = readTakers(takers);
    this.taken = takers;
    this.slots = slots!;
    this.frames++;
  }

  /** The timetable of the groups of the takers now, over the ground the page holds, made at the real time `nowS` (none while no
   * takers are held). */
  walk(nowS: number): Timetable | null {
    const w = this.world, land = this.landOf();
    if (!w || !land || !this.taken) return null;
    const m = w.meta;
    const table = this.tables.of(this.taken, Math.round(m.frames[0].year * YEAR_MONTHS), this.nav(land), m.w, m.cell_m, this.ways.version, () => this.slots!, nowS, this.holes, PLAN_MS);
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

  /** The world's description (none while no takers are held). */
  meta(): World['meta'] | null { return this.world && this.taken ? this.world.meta : null; }

  /** The members drawn inside `shape` (an oriented rectangle with rounded ends, m from the map's corner) at real time `tS`, as the core names them: what a tool
   * hits is what the page draws there, whatever the world's counts say. None where no group is in view. */
  reach(shape: Shape, tS: number): Victim[] {
    const table = this.walk(tS);
    return table ? victimsIn(shape, this.listed ?? [], table.table, (sx, sy) => this.cellAt(sx, sy), this.chases, tS) : [];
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
    const gone = this.holes.undo(stroke);
    if (gone.length) { this.walk(this.last?.nowS ?? 0)?.unname(gone); this.version++; }
  }

  /** The members within `radiusM` m of `at` (m from the map's corner) run away from it from real time `tS` for a few seconds, then stand and watch and
   * walk back to their timetable (the chase's flee, walk-chases.ts); the members `spared` (named dead by a tool, `slay`) do not run. */
  flee(at: V2, radiusM: number, tS: number, spared: readonly Victim[]): void {
    const table = this.walk(tS), land = this.landOf();
    if (!table || !land) return;
    const named = (g: WalkGroup, rank: number) => spared.some(v => v.sx === g.spec.sx && v.sy === g.spec.sy && v.rank === rank && table.table.bySquare.get(g.square)?.some(s => s.row === g.slot && s.cell === v.cell && s.slot === v.group % HERD_SLOTS && s.root === v.root));
    const runners = [...standing(this.listed ?? [], at, radiusM, this.chases, tS)].filter(r => !named(r.g, r.rank)).sort((a, b) => Math.hypot(a.x - at[0], a.y - at[1]) - Math.hypot(b.x - at[0], b.y - at[1]));
    const sprint = (g: WalkGroup) => table.table.bySquare.get(g.square)?.find(s => s.row === g.slot)?.sprintMs ?? 0;
    this.chases.flee(runners.map(r => ({ group: r.g, rank: r.rank, sprintMs: sprint(r.g) })).filter(p => p.sprintMs > 0), at, tS, this.nav(land));
    this.version++;
  }

  /** The cell of the latest frame of takers that holds square (`sx`, `sy`): its id. */
  private cellAt(sx: number, sy: number): number | undefined {
    return this.after.cells.find(c => sx >= Math.round(c.west) && sx < Math.round(c.east) && sy >= Math.round(c.north) && sy < Math.round(c.south))?.cell;
  }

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
    table.startFrame(GROUP_BUILD_MS);
    // The part of the map in view, m from its corner: west, north, east, south.
    const { ox, oy, s, w: W, h: H } = f, box = this.sight.box;
    box[0] = (-ox / s) * m.cell_m; box[1] = (-oy / s) * m.cell_m; box[2] = ((W - ox) / s) * m.cell_m; box[3] = ((H - oy) / s) * m.cell_m;
    this.wakes.begin(t, box, f.lod.mpp <= WAKE_FAR_M && !f.layerView && !this.look.fast && (typeof document === 'undefined' || !document.hidden));
    const groups = this.groupsIn(table, v.span, box, f.lod.bodyLeastM, t);
    this.listWorld(table.table);
    for (const g of groups) g.census.settle(t, between.length() / 1000, !between.running());
    this.building = table.building || this.planning;
    const shown = groups.length > 0 || this.chases.any();
    if (shown && !this.look.fast) this.chases.consider(table, groups, this.nav(land), t);
    this.track(shown ? groups : NO_GROUPS, t);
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
  private track(groups: WalkGroup[], t: number): void {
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
            return wet && wet.depth >= DRINK_DEPTH_M ? { kind: WakeKind.Drink, x: mx, y: my, strength: previous.alpha } : null;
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
