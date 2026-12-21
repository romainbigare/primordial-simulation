// What the map draws next: the screen as the camera puts it (`screenOf`), the plates its versions want in the order to draw them
// and the ground they need (`planFor`, from plate-queue.ts), and which plate to give up (`plateRank`). A plan
// is made again only where the camera moved or something it reads changed.
import type { Camera } from './gesture';
import { cellsInView, copiesOf, immediatePlate, type Screen } from './plate-choice';
import { orderSources } from './plate-sources';
import { rankOf } from './plate-rank';
import { type Grid, type PlateAt, type Squares, PLATE_SIDE, gridOf, resizeGrid, overlaps, parentOf, isBase, levelsAt, squaresOfPlate } from './plate-grid';
import { mirrorOf } from './map-season';
import { placeKey } from './plate-store';
import type { TileMeta } from './ground-types';
import { type Want, groundWanted, queueFor, refinementOrder } from './plate-queue';
import { behind } from './map-version';
import { PlateCompose } from './plate-compose';
import { type Page, across } from './ground-types';
import { plateReads } from './plate-draw';
import { GROUND_STEP, type MapState } from './map-state';
import { MOST_PX_PER_M } from './map-camera';

/** The rank of the plates of the base: below every rank, the floor a jump falls back to, given up last. */
const BASE_RANK = -1;

/** The plan: the screen, the plates to draw in order (each of a version alive, drawn aside where it is of the version pending), the places of the mirror, the plates the screen composes from now (the version pending holds them and never takes their slots), and what it was made for. */
export interface Plan { sc: Screen; queue: (Want & { version: number; aside: boolean; bundle?: number; refinement?: PlateAt[] })[]; arrivals: number; version: number; mirror: Set<number>; visibleGround: Set<number>; dependencies: Map<number, PlateAt[]> }

/** The screen as the map's canvas shows it: its camera, size in css px, the drawn pixels a css pixel and the copies of a
 * globe's columns. */
export function screenOf(st: MapState, g: Grid): Screen {
  const wrap = st.globe !== null && !st.fitted;
  const cam: Camera = { ...st.cam }, w = st.cv.clientWidth, h = st.cv.clientHeight, dpr = st.drawnDpr();
  // The viewport can change independently of the device screen. Keep resident plates and live versions.
  if (g.room.w !== w * dpr || g.room.h !== h * dpr || st.plan?.sc.dpr !== dpr) {
    if (resizeGrid(g, st.room(), mostScale(st))) {
      st.planDue = st.dirty = true;
      st.focusRevision = -1;
    }
  }
  return { cam, then: st.motion.ahead(cam, w, h, st.gesture.focal), w, h, dpr, copies: copiesOf(g, cam, w, wrap), wrap };
}

/** The metres a tape's map reads the plates' grid by: a map has no ground tiles, so its plates are of a grid whose coarsest depth
 * holds the whole map (a side of the next power of two of its squares). */
function tapeMeta(w: number, h: number): TileMeta {
  return { size: 2 ** Math.ceil(Math.log2(Math.max(w, h, 1))), gutter: 0, list_rows: 0, depths: [0, 0], step_most: 0, along_wrap: 0, row: 0, kind_row: 0, place_row: 0, dead_row: 0, walls: [0, 0, 0] };
}

function mostScale(st: MapState): number {
  return MOST_PX_PER_M * (st.land?.tiles.map.cell_m ?? st.cellM) * st.drawnDpr();
}

/** The plates' grid of the map held (its live map's ground, else its squares' own), made anew with the world: the plates drawn,
 * the versions and the jobs are let go. Null where the map holds neither. */
export function gridFor(st: MapState): void {
  const tiles = st.land?.tiles;
  const map = tiles?.map ?? (st.mapOf && st.w ? { w: st.w, h: st.h, cell_m: st.cellM, square_depth: 0 } : null);
  const meta = tiles?.meta ?? (map ? tapeMeta(map.w, map.h) : null);
  st.grid = meta && map ? gridOf(meta, map, mostScale(st), tiles ? GROUND_STEP : 0, st.room()) : null;
  st.store.clear(); st.layer?.tiles.clear(); st.versions.lost(); st.sharp.clear(); st.spared.clear();
  st.resetWork();
  st.beat.clear();
  if (st.grid) { if (st.compose) st.compose.placing = st.grid; else st.compose = new PlateCompose(st.grid); }
}

/** The slot of the plate the pending version shows at `p`: the one drawn aside, else the one kept where it is not behind the version (null: none, or one a change of the ground made stale). */
export function freshSlot(st: MapState, g: Grid, p: PlateAt): number | null {
  const { store } = st, pending = st.versions.pending, aside = store.aside(p);
  const slot = aside ?? (pending ? store.best(p) : null);
  if (slot === null) return null;
  const s = store.slot(slot)!;
  return s.stale || (aside === null && behind(g, s, pending!)) ? null : slot;
}

/** Whether the plate kept at `p` is whole, not stale, and not behind the version shown. */
export function current(st: MapState, g: Grid, p: PlateAt): boolean {
  const slot = st.store.best(p), shown = st.versions.shown;
  return slot !== null && st.store.fresh(p) && (!shown || !behind(g, st.store.slot(slot)!, shown));
}

/** The places of the plates kept that a change of the ground made stale: they are drawn again. */
function staleOf(st: MapState): PlateAt[] {
  const out: PlateAt[] = [];
  for (let i = 0; i < st.store.size; i++) { const s = st.store.slot(i); if (s?.whole && !s.aside && s.stale) out.push(s.at); }
  return out;
}

/** The plan for the screen `sc`: the plates wanted, in the order to draw them, the ground they need asked of the tiles in that order. The plates the screen lacks are drawn in place, of the version
 * shown (the cover first); the version pending is drawn aside, a mirror of the screen (map-season.ts), whether the view moves or rests (plate-queue.ts `queueFor`). */
export function planFor(st: MapState, g: Grid, sc: Screen): Plan {
  // Keep the windows resident at rest, without queuing speculative draws or scheduling
  // another wake for them. A motion sample reopens the prediction budget.
  const moving = sc.cam.s !== sc.then.s || sc.cam.ox !== sc.then.ox || sc.cam.oy !== sc.then.oy;
  st.budget.speculationWake();
  const { versions, store } = st, tiles = st.land?.tiles, { shown, pending } = versions;
  const room = store.size - basePlates(g).length;
  const queue: Plan['queue'] = [], into = shown ?? pending, held = new Set<number>();
  const current = pending ?? into, dependencies = new Map<number, PlateAt[]>();
  // The version fixes the cover generation. A new grid clears the plan, and a new
  // density can change cover thresholds. Reuse only the last plan's matching places.
  const previous = st.plan && st.plan.version === current?.id && st.plan.sc.dpr === sc.dpr ? st.plan.dependencies : null;
  function footprint(p: PlateAt, cover: number): PlateAt[] {
    const reads = plateReads(st, g, p, cover).ground;
    return [...new Map(reads.map(t => [placeKey(t), t])).values()];
  }
  function ready(p: PlateAt): boolean {
    if (!tiles || !current) return true;
    const key = placeKey(p);
    const ground = dependencies.get(key) ?? previous?.get(key) ?? footprint(p, current.cover);
    dependencies.set(key, ground);
    return ground.every(t => tiles.has(t));
  }
  if (into) {
    const mirror = pending && shown ? mirrorOf(g, st.sharp.field) : null;
    mirror?.forEach(at => held.add(placeKey(at)));
    let list = queueFor(g, sc, { kept: p => store.best(p) !== null, fresh: p => freshSlot(st, g, p) !== null, ready, stale: staleOf(st), room, mirror });
    // While a month waits for terrain, use spare slots to sharpen the month still
    // on screen. Reserve the missing mirror first and never request extra ground.
    const refinements = new Map<number, PlateAt[]>();
    if (tiles && pending && shown && !pending.box && pending.fadeMs > 0 && pending.look === shown.look && !versions.fading()) {
      const missing = list.filter(q => !q.want.held && held.has(placeKey(q.want.at)));
      let spare = store.size - store.counts().held - missing.length;
      if (spare > 0 && missing.some(q => !q.want.ready)) {
        list = refinementOrder(g, sc, list, p => store.best(p) !== null, p => {
          if (!spare || !immediatePlate(g, sc, p, false) || (p.depth > g.meta.depths[0] && store.best(parentOf(p)) === null)) return false;
          const ground = footprint(p, shown.cover);
          if (!ground.every(t => tiles.has(t))) return false;
          refinements.set(placeKey(p), ground);
          spare--;
          return true;
        }, held);
      }
    }
    for (const { want, aside } of list) {
      if (want.held || (!moving && !immediatePlate(g, sc, want.at, held.has(placeKey(want.at))))) continue;
      queue.push({ ...want, version: (aside ? pending! : into).id, aside, refinement: refinements.get(placeKey(want.at)) });
    }
  }
  // A pending version already has a strict mirror and spare-slot order.
  if (tiles && shown && !pending && queue.length > 1) {
    const upload = st.budget.estimateMs('ground', tiles.planeBytes());
    orderSources(g, sc, queue, st.gesture.focal, p => store.best(p) !== null, dependencies,
      st.budget.screenMs(PLATE_SIDE ** 2), t => tiles.has(t) ? 0 : upload + (tiles.made(t) ? 0 : tiles.tileCost(t)));
  }
  if (st.hurry) { const under = st.hurry; queue.sort((a, b) => +!(a.why === 'asset' && overlaps(squaresOfPlate(g, a.at), under)) - +!(b.why === 'asset' && overlaps(squaresOfPlate(g, b.at), under))); }
  const visibleGround = new Set<number>();
  tiles?.want(groundWanted(g, sc, queue.filter(w => !w.refinement), w => {
    const ground = dependencies.get(placeKey(w.at)) ?? [];
    if (immediatePlate(g, sc, w.at, held.has(placeKey(w.at)))) for (const t of ground) visibleGround.add(placeKey(t));
    return ground;
  }, t => tiles.tileCost(t), p => held.has(placeKey(p)), extra => tiles.delivery.predict(extra), t => tiles.has(t) || st.budget.speculate(`ground:${placeKey(t)}`, tiles.tileCost(t), performance.now())));
  return { sc, queue, arrivals: tiles?.arrivals ?? 0, version: versions.current?.id ?? 0, mirror: held, visibleGround, dependencies };
}

/** The page of the ground the live layers over the screen read through (`Land.screen`): at the depth the plates shown read, under the
 * squares of the cells of the screen. */
export function screenPage(st: MapState, g: Grid, sc: Screen): Page {
  const fine = levelsAt(g, sc.cam.s * sc.dpr).fine, [d0, d1] = g.meta.depths, depth = Math.min(Math.max(fine - g.groundStep, d0), d1);
  const cells = cellsInView(g, sc, fine).map(at => squaresOfPlate(g, at));
  const under: Squares = cells.length ? [Math.min(...cells.map(c => c[0])), Math.min(...cells.map(c => c[1])), Math.max(...cells.map(c => c[2])), Math.max(...cells.map(c => c[3]))] : [0, 0, g.map.w, g.map.h];
  return st.land!.tiles.pageFor(depth, under);
}

/** The rank of a plate for the store to give up the one of most: its rank (plate-rank.ts `rankOf`) for the screen `sc`, `held` naming the plates resident, and below every rank the plates of the base. */
export function plateRank(g: Grid, sc: Screen, held: (p: PlateAt) => boolean): (p: PlateAt) => number { const rank = rankOf(g, sc, held); return p => (isBase(g, p) ? BASE_RANK : rank(p)); }

/** Whether the plate at `p` is one the version shown spares (`MapState.spared`: all the field can read) or one the version pending holds (`Plan.mirror`): never given up for another plate. */
export function spares(st: MapState, plan: Plan): (p: PlateAt) => boolean { return p => st.spared.has(placeKey(p)) || plan.mirror.has(placeKey(p)); }

/** Every plate of the base: all of the coarsest `BASE_DEPTHS` depths (the slots the plan leaves for them). */
function basePlates(g: Grid): PlateAt[] {
  const out: PlateAt[] = [];
  for (let depth = g.meta.depths[0]; isBase(g, { depth, x: 0, y: 0 }); depth++) {
    const [nx, ny] = across(g.meta, g.map, depth);
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) out.push({ depth, x, y });
  }
  return out;
}
