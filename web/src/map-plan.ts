// What the map draws next: the screen as the camera puts it (`screenOf`), the plates its versions want in the order to draw them
// and the ground they need (`planFor`, from plate-queue.ts), and which plate to give up (`plateReach`). A plan
// is made again only where the camera moved or something it reads changed.
import type { Camera } from './gesture';
import { cellsInView, copiesOf, reach, type Screen } from './plate-choice';
import { type Grid, type PlateAt, type Squares, gridOf, overlaps, groundUnder, isBase, levelsAt, squaresOfPlate } from './plate-grid';
import { mirrorOf } from './map-month';
import { choose } from './plate-choice';
import { placeKey } from './plate-store';
import { type TileMeta, type Page, across } from './ground-types';
import { type Want, groundWanted, queueFor } from './plate-queue';
import type { Slot } from './plate-store';
import type { Version } from './map-version';
import { PlateCompose } from './plate-compose';
import { MARKS_REACH_M } from './textures';
import { GROUND_STEP, type MapState } from './map-state';
import { MOST_PX_PER_M } from './map-camera';

/** The reach of the plates of the base: below every reach, the floor a jump falls back to, given up last. */
const BASE_REACH = -1;

/** The plan: the screen, the plates to draw in order (each of a version alive, drawn aside where it is of the version pending), the places the plates the screen reads stand at (the version pending never takes their slots), and what it was made for. */
export interface Plan { sc: Screen; queue: (Want & { version: number; aside: boolean })[]; arrivals: number; version: number; reads: Set<number> }

/** The screen as the map's canvas shows it: its camera, size in css px, the drawn pixels a css pixel and the copies of a
 * globe's columns. */
export function screenOf(st: MapState, g: Grid): Screen {
  const wrap = st.globe !== null && !st.fitted;
  const cam: Camera = { ...st.cam }, w = st.cv.clientWidth, h = st.cv.clientHeight;
  return { cam, w, h, dpr: st.drawnDpr(), copies: copiesOf(g, cam, w, wrap), wrap };
}

/** The metres a tape's map reads the plates' grid by: a map has no ground tiles, so its plates are of a grid whose coarsest depth
 * holds the whole map (a side of the next power of two of its squares). */
function tapeMeta(w: number, h: number): TileMeta {
  return { size: 2 ** Math.ceil(Math.log2(Math.max(w, h, 1))), gutter: 0, depths: [0, 0], step_most: 0, along_wrap: 0, row: 0, kind_row: 0, place_row: 0, dead_row: 0, walls: [0, 0, 0] };
}

/** The plates' grid of the map held (its live map's ground, else its squares' own), made anew with the world: the plates drawn,
 * the versions and the jobs are let go. Null where the map holds neither. */
export function gridFor(st: MapState): void {
  const tiles = st.land?.tiles, mostPx = MOST_PX_PER_M * (tiles?.map.cell_m ?? st.cellM) * st.drawnDpr();
  const map = tiles?.map ?? (st.mapOf && st.w ? { w: st.w, h: st.h, cell_m: st.cellM, square_depth: 0 } : null);
  const meta = tiles?.meta ?? (map ? tapeMeta(map.w, map.h) : null);
  st.grid = meta && map ? gridOf(meta, map, mostPx, tiles ? GROUND_STEP : 0) : null;
  st.store.clear(); st.versions.lost();
  st.job = null; st.drawing = null; st.plan = null; st.planDue = true;
  if (st.grid) { if (st.compose) st.compose.placing = st.grid; else st.compose = new PlateCompose(st.grid); }
}

/** Whether the plate in slot `s` is of a month before the version `v` (under the squares of a version of a box: of a version before it; outside them: of one before the last of the whole map): it is to be drawn again. */
export function behind(g: Grid, s: Pick<Slot, 'at' | 'version'>, v: Version): boolean { return s.version < (v.box !== null && overlaps(squaresOfPlate(g, s.at), v.box) ? v.id : v.base); }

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

/** Whether the ground the plate `p` reads is on the GPU (a map of a tape reads none). */
function groundReady(st: MapState, g: Grid, p: PlateAt): boolean { return !st.land || groundUnder(g, p, MARKS_REACH_M).every(t => st.land!.tiles.has(t)); }

/** The plan for the screen `sc`: the plates wanted, in the order to draw them, the ground they need asked of the tiles in that order. The plates the screen lacks are drawn in place, of the version
 * shown (the cover first); the version pending is drawn aside, a mirror of the screen (map-month.ts), whether the view moves or rests (plate-queue.ts `queueFor`). */
export function planFor(st: MapState, g: Grid, sc: Screen): Plan {
  const { versions, store } = st, tiles = st.land?.tiles, { shown, pending } = versions;
  const room = Math.floor((store.size - basePlates(g).length) / (pending && shown ? 2 : 1));
  const queue: Plan['queue'] = [], into = shown ?? pending, reads = new Set<number>();
  if (into) {
    const mirror = pending && shown ? mirrorOf(g, choose(g, sc, p => store.best(p))) : null;
    mirror?.forEach(at => reads.add(placeKey(at)));
    const list = queueFor(g, sc, { kept: p => store.best(p) !== null, fresh: p => freshSlot(st, g, p) !== null, ready: p => groundReady(st, g, p), stale: staleOf(st), room, mirror });
    for (const { want, aside } of list) if (!want.held) queue.push({ ...want, version: (aside ? pending! : into).id, aside });
  }
  if (st.hurry) { const under = st.hurry; queue.sort((a, b) => +!(a.why === 'asset' && overlaps(squaresOfPlate(g, a.at), under)) - +!(b.why === 'asset' && overlaps(squaresOfPlate(g, b.at), under))); }
  tiles?.want(groundWanted(g, sc, queue, MARKS_REACH_M));
  return { sc, queue, arrivals: tiles?.arrivals ?? 0, version: versions.current?.id ?? 0, reads };
}

/** The page of the ground the live layers over the screen read through (`Land.screen`): at the depth the plates shown read, under the
 * squares of the cells of the screen. */
export function screenPage(st: MapState, g: Grid, sc: Screen): Page {
  const fine = levelsAt(g, sc.cam.s * sc.dpr).fine, [d0, d1] = g.meta.depths, depth = Math.min(Math.max(fine - g.groundStep, d0), d1);
  const cells = cellsInView(g, sc, fine).map(at => squaresOfPlate(g, at));
  const under: Squares = cells.length ? [Math.min(...cells.map(c => c[0])), Math.min(...cells.map(c => c[1])), Math.max(...cells.map(c => c[2])), Math.max(...cells.map(c => c[3]))] : [0, 0, g.map.w, g.map.h];
  return st.land!.tiles.pageFor(depth, under);
}

/** The reach of a plate for the store to give up the one of most: `reach` from the screen `sc`, and below every reach the plates of the base. */
export function plateReach(g: Grid, sc: Screen): (p: PlateAt) => number { return p => (isBase(g, p) ? BASE_REACH : reach(g, sc, p)); }

/** Whether the plan says the screen reads the plate at `p`: a plate the version pending is never drawn over. */
export function reads(plan: Plan): (p: PlateAt) => boolean { return p => plan.reads.has(placeKey(p)); }

/** Every plate of the base: all of the coarsest `BASE_DEPTHS` depths (the slots the plan leaves for them). */
function basePlates(g: Grid): PlateAt[] {
  const out: PlateAt[] = [];
  for (let depth = g.meta.depths[0]; isBase(g, { depth, x: 0, y: 0 }); depth++) {
    const [nx, ny] = across(g.meta, g.map, depth);
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) out.push({ depth, x, y });
  }
  return out;
}
