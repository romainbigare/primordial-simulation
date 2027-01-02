// The camera: what part of the map the screen shows, where a pointer lands on it, and the moves that set it (fit, zoom, a
// flight to a place).
import { aimed, groundHeight, tilted } from './map-surface';
import { schedule } from './schedule';
import { ownMotion, setOwnMotion } from './view-rest';
import type { MapState } from './map-state';
import type { View } from './map-types';

/** The most pixels a metre takes on screen, and the least share of the fit's that a zoom out takes the map to. */
export const MOST_PX_PER_M = 80;
const LEAST_ZOOM = 0.5;

/** While a pointer is down on the map, or the view moved within this long, ms, it moves (`MapView.handBusy`): the frame
 * the map's hand is busy. */
export const MOVE_REST_MS = 120;

/** Whether the view moves: a pointer is down on the map or it moved within `MOVE_REST_MS`. */
export function moving(st: MapState): boolean { return st.gesture.size > 0 || performance.now() - st.movedAt < MOVE_REST_MS; }

/** How fast the camera moves, as the share of the way from the rest target to the moving target that the time of a step and a batch's landing are cut and the frames come first (job-budget.ts `JobBudget`, camera-motion.ts `pace`). */
export function pace(st: MapState): number { return st.motion.pace(performance.now(), st.cv.clientWidth, st.cv.clientHeight); }

/** How long a flight of the camera to a place takes, ms (`lookAt`). */
const LOOK_MS = 900;
/** A view that stays with a place closes on it with this time constant, ms, so it lags a steady motion by that much of it. */
export const FOLLOW_MS = 250;
/** A view that stays with a place draws no new frame while the place is nearer its rest than this, css px. */
const FOLLOW_LEAST_PX = 0.5;

/** A place a flight goes to: a point, squares, or what says where it is now (null: it is gone, and the camera stops where it is). */
export type Place = readonly [number, number] | (() => readonly [number, number] | null);

/** The part of the map in view. */
export function viewOf(st: MapState): View {
  const { cam, w, h } = st, box = wholeScreen(st);
  const x0 = Math.max(0, box.x), y0 = Math.max(0, box.y);
  const x1 = Math.min(w, box.x + box.w), y1 = Math.min(h, box.y + box.h);
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0), s: cam.s, zoom: cam.s / st.fitScale() };
}

/** The whole screen in squares, past the map's edges too (its corner and size). */
export function wholeScreen(st: MapState): { x: number; y: number; w: number; h: number } {
  const { cam } = st;
  const h = st.land ? groundHeight(st) : st.cv.clientHeight;
  const pad = (h - st.cv.clientHeight) / 2;
  return { x: -cam.ox / cam.s, y: -(cam.oy + pad) / cam.s, w: st.cv.clientWidth / cam.s, h: h / cam.s };
}

/** The part of the map the controls over it leave free, css px of its canvas. */
export function freePart(st: MapState): { x: number; y: number; w: number; h: number } {
  const [top, right, bottom, left] = st.covered;
  return { x: left, y: top, w: st.cv.clientWidth - left - right, h: st.cv.clientHeight - top - bottom };
}

/** The player acted on the map, or the view is sent elsewhere: the flight under way, and what the view stays with, are let go. */
export function cameraLetGo(st: MapState): void {
  schedule.cancel(st.flight);
  setOwnMotion(false);
}

export function fit(st: MapState): void {
  cameraLetGo(st);
  const { x: left, y: top, w: freeW, h: freeH } = freePart(st);
  const [x0, y0, x1, y1] = st.fillScreen && st.focus ? st.focus : [0, 0, st.w, st.h];
  const k = st.fillScreen ? Math.min(freeW / (x1 - x0), freeH / (y1 - y0)) || 1 : st.fitScale();
  st.cam = { s: k, ox: left + freeW / 2 - ((x0 + x1) / 2) * k, oy: top + freeH / 2 - ((y0 + y1) / 2) * k };
  st.fitted = true; st.invalidate();
}

/** Draw the map out to the screen's edges and fit it to `focus` (squares: x0, y0, x1, y1; null: the whole map), or
 * not (`fill` false: the map on the page, fitted whole). */
export function setFill(st: MapState, fill: boolean, focus: [number, number, number, number] | null): void {
  st.fillScreen = fill; st.focus = focus;
  if (st.fitted && st.w) fit(st); else st.invalidate();
}

/** The controls over the map now cover its edges `covered` (css px: top, right, bottom, left); a fitted map fits
 * anew. */
export function setCovered(st: MapState, covered: [number, number, number, number]): void {
  if (covered.every((v, k) => v === st.covered[k])) return;
  st.covered = covered;
  if (st.fitted && st.w) fit(st); else st.redraw();
}

/** Place one sample of a camera path on the canvas, in CSS pixels. */
export function framePlace(st: MapState, x: number, y: number, s: number, px: number, py: number): void {
  st.cam = st.land && tilted(st) ? aimed(st, x, y, s, px, py) : { s, ox: px - x * s, oy: py - y * s };
  st.fitted = false; viewMoved(st); st.invalidate();
}

/** Fly the camera to `place` at `s` css px a square (as `limit` allows), the place coming to rest at css px (px, py) of the map's canvas; the
 * flight eases over `LOOK_MS`, its scale on a log scale, toward where the place is at each frame. A place that says where it is, the view
 * then stays with, at that scale, until it is let go (`cameraLetGo`). */
export function lookAt(st: MapState, place: Place, s: number, px: number, py: number): void {
  cameraLetGo(st);
  // (Sent elsewhere, the view is no longer the fit: a control that changes size under way fits nothing anew.)
  st.fitted = false;
  const from = { ...st.cam }, to = limit(st, s), t0 = performance.now(), at = typeof place === 'function' ? place : () => place;
  const [fx, fy] = placeUnder(st, px, py);
  let was = t0;
  const stay = () => {
    const aim = at(), now = performance.now();
    if (!aim) return cameraLetGo(st);
    const [x, y] = placeUnder(st, px, py), dx = aim[0] - x, dy = aim[1] - y;
    if (Math.hypot(dx, dy) * st.cam.s >= FOLLOW_LEAST_PX) {
      const k = 1 - Math.exp(-(now - was) / FOLLOW_MS);
      setOwnMotion(true);
      framePlace(st, x + dx * k, y + dy * k, st.cam.s, px, py);
    }
    was = now;
    st.flight = schedule.next(stay);
  };
  const fly = () => {
    const aim = at();
    if (!aim) return;
    was = performance.now();
    const t = Math.min(1, (was - t0) / LOOK_MS), e = t * t * (3 - 2 * t);
    const k = from.s * (to / from.s) ** e, cx = fx + (aim[0] - fx) * e, cy = fy + (aim[1] - fy) * e;
    framePlace(st, cx, cy, k, px, py);
    if (t < 1) st.flight = schedule.next(fly);
    else if (typeof place === 'function') st.flight = schedule.next(stay);
  };
  st.flight = schedule.next(fly);
}

/** The place in the middle of the part of the map the controls leave free, squares. */
export function sightAt(st: MapState): [number, number] {
  const { x, y, w, h } = freePart(st);
  return placeUnder(st, x + w / 2, y + h / 2);
}

/** The place under css px (x, y) of the map's canvas, squares. */
export function placeUnder(st: MapState, x: number, y: number): [number, number] {
  const mesh = st.land && st.terrain.mesh(st, st.cam);
  return [(x - st.cam.ox) / st.cam.s, ((mesh ? mesh.planY(x, y) : y) - st.cam.oy) / st.cam.s];
}

export function resize(st: MapState): void {
  // After the first picture the frame that draws sizes the GPU canvas (map-frame.ts `sizeCanvas`).
  const { clientWidth, clientHeight } = st.cv;
  if (!clientWidth || !clientHeight) return;
  for (const [c, d] of [[st.versions.shown || st.sent?.screen ? null : st.gpuCv, st.drawnDpr()], [st.cv, st.dpr()]] as const) if (c) {
    const width = Math.round(clientWidth * d), height = Math.round(clientHeight * d);
    if (c.width !== width) c.width = width;
    if (c.height !== height) c.height = height;
  }
  if (st.fitted && st.w) fit(st);
}

export function cellAt(st: MapState, px: number, py: number): number {
  const at = placeUnder(st, px, py);
  let x = Math.floor(at[0]);
  const y = Math.floor(at[1]);
  if (st.globe && !st.fitted) x = ((x % st.w) + st.w) % st.w; // the map repeats east and west
  return x >= 0 && y >= 0 && x < st.w && y < st.h ? y * st.w + x : -1;
}

/** The view moved now (by a hand or a flight: `moving`), or on its own, after what it stays with. */
export function viewMoved(st: MapState): void {
  if (!ownMotion()) st.movedAt = performance.now();
  st.painterMoved();
}

  /** The scale a camera may take nearest `s`, css px a square: from `LEAST_ZOOM` of the fit to `MOST_PX_PER_M`. */
export function limit(st: MapState, s: number): number { return Math.min(Math.max(s, st.fitScale() * LEAST_ZOOM), MOST_PX_PER_M * st.cellM); }

export function zoomAt(st: MapState, px: number, py: number, k: number): void {
  cameraLetGo(st);
  const c = st.cam, s = limit(st, c.s * k);
  const [x, y] = placeUnder(st, px, py);
  st.cam = st.land && tilted(st) ? aimed(st, x, y, s, px, py) : { s, ox: px - x * s, oy: py - y * s };
  st.fitted = false; viewMoved(st); st.invalidate();
}
