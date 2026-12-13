// What the map draws next: the screen as the camera puts it (`screenOf`), the plates its versions want in the order to draw them
// and the ground they need (`planFor`, from plate-queue.ts), and the plates the screen shows from and keeps (`pinsOf`). A plan
// is made again only where the camera moved or something it reads changed.
import type { Camera } from './gesture';
import { cellsInView, copiesOf, pyramid, type Screen } from './plate-choice';
import { type Grid, type PlateAt, type Squares, gridOf, overlaps, groundUnder, isBase, levelsAt, squaresOfPlate } from './plate-grid';
import type { TileMeta } from './ground-types';
import { type Motion2, type Want, wants } from './plate-queue';
import { type Slot, placeKey } from './plate-store';
import type { Version } from './map-version';
import { PlateCompose } from './plate-compose';
import { type Page, across, keyOf } from './ground-types';
import { MARKS_REACH_M } from './textures';
import { GROUND_STEP, type MapState } from './map-state';
import { MOST_PX_PER_M, moving } from './map-camera';

/** Slots kept free of what the plan wants, for the plate in hand and the plates the screen shows that are not in the plan. */
const SLACK_SLOTS = 8;
/** The share of the last frame's motion that stays in the motion the plan looks ahead by (a fling's frames are not alike). */
const MOTION_KEEP = 0.5;

/** The plan: the screen, the camera's motion, the plates to draw in order (each of a version alive, and drawn aside where it is of a refresh), and what it was made for (whether the view rested). */
export interface Plan { sc: Screen; at: number; motion: Motion2; queue: (Want & { version: number; aside: boolean })[]; arrivals: number; version: number; rest: boolean }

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

/** Whether the plate in slot `s` is of a month before the version `v` (under the squares of a version of a box: of a version before it; outside them: of one before the last of the whole map): it is to be drawn again. */
export function behind(g: Grid, s: Slot, v: Version): boolean { return s.version < (v.box !== null && overlaps(squaresOfPlate(g, s.at), v.box) ? v.id : v.base); }

/** The slot of the plate the pending version shows at `p`: the one drawn aside, else the one kept where it is not behind the version (null: none). */
export function freshSlot(st: MapState, g: Grid, p: PlateAt): number | null {
  const { store } = st, pending = st.versions.pending, aside = store.aside(p);
  if (aside !== null || !pending) return aside;
  const kept = store.best(p);
  return kept !== null && !behind(g, store.slot(kept)!, pending) ? kept : null;
}

/** Whether the plate kept at `p` is whole, not stale, and not behind the version shown. */
export function current(st: MapState, g: Grid, p: PlateAt): boolean {
  const slot = st.store.best(p), shown = st.versions.shown;
  return slot !== null && st.store.fresh(p) && (!shown || !behind(g, st.store.slot(slot)!, shown));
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

/** The places of the plates kept that are to be drawn again, in the order of the store: those a tool made stale (a change of the ground), and, where `months`, those behind version `v`. */
function staleOf(st: MapState, g: Grid, v: Version, months: boolean): PlateAt[] {
  const out: PlateAt[] = [];
  for (let i = 0; i < st.store.size; i++) { const s = st.store.slot(i); if (s?.whole && !s.aside && (s.stale || (months && behind(g, s, v)))) out.push(s.at); }
  return out;
}

/** Whether the ground the plate `p` reads is on the GPU (a map of a tape reads none). */
function groundReady(st: MapState, g: Grid, p: PlateAt): boolean { return !st.land || groundUnder(g, p, MARKS_REACH_M).every(t => st.land!.tiles.has(t)); }

/** The tiles of the ground to ask for, in the order of need: those under the screen's cells (the live layer reads them), then those the plates of `queue` need, in its order. */
function groundKeys(g: Grid, sc: Screen, queue: Plan['queue']): PlateAt[] {
  const keys: PlateAt[] = [], seen = new Set<number>();
  const add = (t: PlateAt) => { const key = keyOf(t.depth, t.x, t.y); if (!seen.has(key)) { seen.add(key); keys.push(t); } };
  for (const at of cellsInView(g, sc, levelsAt(g, sc.cam.s * sc.dpr).fine)) groundUnder(g, at, 0).forEach(add);
  for (const w of queue) groundUnder(g, w.at, MARKS_REACH_M).forEach(add);
  return keys;
}

/** The plan for the screen `sc` at time `now`: the plates wanted, in the order to draw them, the ground they need asked of the tiles in that order.
 * The plates kept are drawn in place, of the version shown (the cover first while a refresh is drawn: the screen shows the plates kept), and, once it is shown, the plates
 * behind it drawn again. Where the view rests and a refresh is pending, its plates are wanted too, to be drawn aside. While the view moves no refresh is drawn. */
export function planFor(st: MapState, g: Grid, sc: Screen, now: number): Plan {
  const { versions, store } = st, tiles = st.land?.tiles, motion = motionSince(sc, st.plan, now), rest = !moving(st), { pending } = versions;
  const room = Math.floor((store.size - SLACK_SLOTS - basePlates(g).length) / (pending && versions.shown ? 2 : 1));
  const queue: Plan['queue'] = [], into = versions.shown ?? pending;
  if (into) {
    const list = wants(g, sc, motion, p => store.best(p) !== null, p => groundReady(st, g, p), staleOf(st, g, into, rest && !pending), room);
    for (const w of list) {
      if (w.held) store.touch(store.best(w.at)!, st.frames);
      else if (!pending || !versions.shown || w.why === 'cover' || w.why === 'asset') queue.push({ ...w, version: into.id, aside: false });
    }
  }
  if (pending && versions.shown && rest) {
    for (const w of wants(g, sc, motion, p => freshSlot(st, g, p) !== null, p => groundReady(st, g, p), [], room)) {
      if (w.held) store.touch(freshSlot(st, g, w.at)!, st.frames); else queue.push({ ...w, version: pending.id, aside: true });
    }
  }
  if (st.hurry) { const under = st.hurry; queue.sort((a, b) => +!(a.why === 'asset' && overlaps(squaresOfPlate(g, a.at), under)) - +!(b.why === 'asset' && overlaps(squaresOfPlate(g, b.at), under))); }
  tiles?.want(groundKeys(g, sc, queue));
  return { sc, at: now, motion, queue, arrivals: tiles?.arrivals ?? 0, version: versions.current?.id ?? 0, rest };
}

/** The page of the ground the live layers over the screen read through (`Land.screen`): at the depth the plates shown read, under the
 * squares of the cells of the screen. */
export function screenPage(st: MapState, g: Grid, sc: Screen): Page {
  const fine = levelsAt(g, sc.cam.s * sc.dpr).fine, [d0, d1] = g.meta.depths, depth = Math.min(Math.max(fine - g.groundStep, d0), d1);
  const cells = cellsInView(g, sc, fine).map(at => squaresOfPlate(g, at));
  const under: Squares = cells.length ? [Math.min(...cells.map(c => c[0])), Math.min(...cells.map(c => c[1])), Math.max(...cells.map(c => c[2])), Math.max(...cells.map(c => c[3]))] : [0, 0, g.map.w, g.map.h];
  return st.land!.tiles.pageFor(depth, under);
}

/** The plates that must stay resident: those the screen shows from at the depth shown and every ancestor of them, and the base. Keyed by `placeKey`. */
export function pinsOf(g: Grid, sc: Screen): Set<number> {
  const out = new Set<number>();
  for (const p of [...pyramid(g, sc), ...basePlates(g)]) out.add(placeKey(p));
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
