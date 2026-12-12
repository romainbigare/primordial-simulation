// What the map draws next: the screen as the camera puts it (`screenOf`), the plates its versions want in the order to draw them
// and the ground they need (`planFor`, from plate-queue.ts), and the plates the screen shows from and keeps (`pinsOf`). A plan
// is made again only where the camera moved or something it reads changed.
import type { Camera } from './gesture';
import { cellsInView, copiesOf, pyramid, type Screen } from './plate-choice';
import { type Grid, type PlateAt, type Squares, gridOf, groundUnder, isBase, levelsAt, squaresOfPlate, texelM } from './plate-grid';
import { detailSide, sideFor } from './detail';
import type { TileMeta } from './ground-types';
import { type Motion2, type Want, wants } from './plate-queue';
import { STALE_ASSETS, placeKey, type Slot } from './plate-store';
import { PlateCompose } from './plate-compose';
import { type Page, across, keyOf } from './ground-types';
import { FELL_REACH, LATTICES, REACH, ROWS_MOST } from './lattices';
import { GROUND_STEP, PLATE_SLOTS, type MapState } from './map-state';
import { MOST_PX_PER_M } from './map-camera';

/** The farthest a mark or a shadow reaches past the plate it is drawn into, m: a felled trunk lies as far as the trees' lattice
 * allows (lattices.ts `FELL_REACH`), a standing mark as far as it looks south for a plant (`ROWS_MOST`, `REACH`). */
export const GROUND_REACH_M = Math.max(FELL_REACH * LATTICES[2], (ROWS_MOST + REACH[2]) * LATTICES[2]);
/** Slots kept free of what the plan wants, for the plate in hand and the plates the screen shows that are not in the plan. */
const SLACK_SLOTS = 8;
/** The share of the last frame's motion that stays in the motion the plan looks ahead by (a fling's frames are not alike). */
const MOTION_KEEP = 0.5;

/** The plan: the screen, the camera's motion, the plates to draw in order (of any version alive), and what it was made for. */
export interface Plan { sc: Screen; at: number; motion: Motion2; queue: (Want & { version: number })[]; arrivals: number; version: number }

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
  st.job = null; st.drawing = null; st.plan = null; st.planDue = true; st.pins.clear();
  if (st.grid) { if (st.compose) st.compose.placing = st.grid; else st.compose = new PlateCompose(st.grid); }
}

/** Whether plate `s` was drawn with a set of the detail smaller than the one now, and its texel needs the larger. */
function outgrown(g: Grid, s: Slot): boolean { return s.assets < detailSide() && sideFor(texelM(g, s.at.depth)) > s.assets; }

/** Whether plate `p` of version `id` is resident with the assets it needs. */
export function current(st: MapState, g: Grid, p: PlateAt, id: number): boolean {
  const slot = st.store.best(p, id), s = slot === null ? null : st.store.slot(slot);
  return s !== null && s.assets !== STALE_ASSETS && !outgrown(g, s);
}

/** A larger set of the ground's detail came: the plates whole that its texel needs are drawn again (they show till then). */
export function staleByDetail(st: MapState): void {
  const g = st.grid;
  if (!g) return;
  for (let i = 0; i < PLATE_SLOTS; i++) { const s = st.store.slot(i); if (s?.whole && outgrown(g, s)) s.assets = STALE_ASSETS; }
}

/** The camera's motion since the last plan, css px and octaves a second, half of the last plan's kept (a plan is made every
 * frame the camera moves, and two frames of a gesture are not alike). */
function motionSince(sc: Screen, before: Plan | null, now: number): Motion2 {
  if (!before || now <= before.at) return { vx: 0, vy: 0, zoom: 0 };
  const dt = (now - before.at) / 1000, c = before.sc.cam, k = Math.log2(sc.cam.s / c.s), mid = { x: sc.w / 2, y: sc.h / 2 };
  const from = { x: mid.x + (c.ox - mid.x) * (sc.cam.s / c.s), y: mid.y + (c.oy - mid.y) * (sc.cam.s / c.s) };
  const now2 = { vx: (sc.cam.ox - from.x) / dt, vy: (sc.cam.oy - from.y) / dt, zoom: k / dt };
  const was = before.motion;
  return { vx: MOTION_KEEP * was.vx + (1 - MOTION_KEEP) * now2.vx, vy: MOTION_KEEP * was.vy + (1 - MOTION_KEEP) * now2.vy, zoom: MOTION_KEEP * was.zoom + (1 - MOTION_KEEP) * now2.zoom };
}

/** The whole plates of the version shown whose assets are gone (a larger set of the ground's detail came, a tool changed the
 * ground), in the order of the store. */
function staleOf(st: MapState, version: number): PlateAt[] {
  const out: PlateAt[] = [];
  for (let i = 0; i < PLATE_SLOTS; i++) { const s = st.store.slot(i); if (s?.whole && s.version === version && s.assets === STALE_ASSETS) out.push(s.at); }
  return out;
}

/** Whether plate `p` lies under any of the squares `under`. */
function touches(g: Grid, p: PlateAt, under: Squares): boolean {
  const [x0, y0, x1, y1] = squaresOfPlate(g, p);
  return x0 < under[2] && x1 > under[0] && y0 < under[3] && y1 > under[1];
}

/** Whether the ground the plate `p` reads is on the GPU (a map of a tape reads none). */
function groundReady(st: MapState, g: Grid, p: PlateAt): boolean { return !st.land || groundUnder(g, p, GROUND_REACH_M).every(t => st.land!.tiles.has(t)); }

/** The tiles of the ground to ask for, in the order the plates of `queue` need them, then those under the screen's cells. */
function groundKeys(g: Grid, sc: Screen, queue: Plan['queue']): PlateAt[] {
  const keys: PlateAt[] = [], seen = new Set<number>();
  const add = (t: PlateAt) => { const key = keyOf(t.depth, t.x, t.y); if (!seen.has(key)) { seen.add(key); keys.push(t); } };
  for (const w of queue) groundUnder(g, w.at, GROUND_REACH_M).forEach(add);
  for (const at of cellsInView(g, sc, levelsAt(g, sc.cam.s * sc.dpr).fine)) groundUnder(g, at, 0).forEach(add);
  return keys;
}

/** The plan for the screen `sc` at time `now`: the plates wanted for each version alive, in the order to draw them (the cover of the
 * version shown first, then those of the version pending), the ground they need asked of the tiles in that order. */
export function planFor(st: MapState, g: Grid, sc: Screen, now: number): Plan {
  const { versions, store } = st, tiles = st.land?.tiles, motion = motionSince(sc, st.plan, now);
  const room = Math.floor((PLATE_SLOTS - SLACK_SLOTS - basePlates(g).length) / (versions.pending && versions.shown ? 2 : 1));
  const queue: Plan['queue'] = [];
  for (const v of [versions.shown, versions.pending]) {
    if (!v) continue;
    const list = wants(g, sc, motion, p => store.best(p, v.id) !== null, p => groundReady(st, g, p), staleOf(st, v.id), room);
    // (Of the version shown only the cover is drawn while another is pending: its other plates are not shown again.)
    for (const w of list) {
      if (w.held) store.touch(store.best(w.at, v.id)!, st.frames);
      else if (v === versions.pending || !versions.pending || w.why === 'cover') queue.push({ ...w, version: v.id });
    }
  }
  if (st.hurry) { const under = st.hurry; queue.sort((a, b) => +!(a.why === 'asset' && touches(g, a.at, under)) - +!(b.why === 'asset' && touches(g, b.at, under))); }
  tiles?.want(groundKeys(g, sc, queue));
  return { sc, at: now, motion, queue, arrivals: tiles?.arrivals ?? 0, version: versions.current?.id ?? 0 };
}

/** The page of the ground the live layers over the screen read through (`Land.screen`): at the depth the plates shown read, under the
 * squares of the cells of the screen. */
export function screenPage(st: MapState, g: Grid, sc: Screen): Page {
  const fine = levelsAt(g, sc.cam.s * sc.dpr).fine, [d0, d1] = g.meta.depths, depth = Math.min(Math.max(fine - g.groundStep, d0), d1);
  const cells = cellsInView(g, sc, fine).map(at => squaresOfPlate(g, at));
  const under: Squares = cells.length ? [Math.min(...cells.map(c => c[0])), Math.min(...cells.map(c => c[1])), Math.max(...cells.map(c => c[2])), Math.max(...cells.map(c => c[3]))] : [0, 0, g.map.w, g.map.h];
  return st.land!.tiles.pageFor(depth, under);
}

/** The plates that must stay resident: for each version alive, those the screen shows from at the depth shown and every ancestor
 * of them, and the base. Keyed by `placeKey`. */
export function pinsOf(st: MapState, g: Grid, sc: Screen): Set<number> {
  const out = new Set<number>(), shape = pyramid(g, sc), { versions } = st;
  for (const id of versions.alive()) {
    for (const p of shape) out.add(placeKey(p, id));
    if (id === versions.shown?.id || id === versions.pending?.id) for (const p of basePlates(g)) out.add(placeKey(p, id));
  }
  return out;
}

/** Every plate of the base: all of the coarsest `BASE_DEPTHS` depths. */
function basePlates(g: Grid): PlateAt[] {
  const out: PlateAt[] = [];
  for (let depth = g.meta.depths[0]; isBase(g, { depth, x: 0, y: 0 }); depth++) {
    const [nx, ny] = across(g.meta, g.map, depth);
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) out.push({ depth, x, y });
  }
  return out;
}
