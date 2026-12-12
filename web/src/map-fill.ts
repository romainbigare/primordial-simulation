// The bare part of the view while it moves, filled at once: where no picture sharp enough covers the map in view (a
// fling, a zoom out), the strips left bare are drawn anew now, each into a texture of its own with its own camera, at the
// scale a frame drawn as the view moves takes (`moveScale`), and shown under the last picture. The view never shows
// the page's sea or only a flat floor where the map is.
import { HeldGpu } from './gpu';
import { drawInto } from './map-drawing';
import { dropPicture, sized } from './map-pictures';
import { moveScale } from './map-policy';
import { picOf } from './map-types';
import type { MapState } from './map-state';
import type { Pic, Rect } from './map-types';

/** A picture covers the map in view for a fill if it holds at least this share of the screen's pixels a css pixel: a
 * softer one (the floor, a wide ring) is flat colour at a close view, which looks as bare as the sea does. */
const FILL_SOFT = 1 / 8;
/** The share of the screen's area the bare part of the map in view must pass before it is filled: a sliver is left to
 * the pictures about the view. */
const FILL_LEAST = 0.02;
/** A strip is drawn this share of the screen's narrower side wider on each side, so the soft edge of the picture beside
 * it (picture.wgsl `EDGE_FADE`, no wider than this) lies over the strip and never shows what is under both. */
const FILL_OVERLAP = 0.15;
/** The most strips filled in one frame (the largest), the most strips kept (the oldest is let go beyond), and the most
 * fill draws on the card at once (more would pile up behind a slow card). */
const FILL_STRIPS = 4, FILLS_KEPT = 8, FILLS_ON_CARD = 3;

/** The parts of rectangle `a` that rectangle `b` leaves (up to four; `a` where they do not meet). */
function without(a: Rect, b: Rect): Rect[] {
  if (b[0] >= a[2] || b[2] <= a[0] || b[1] >= a[3] || b[3] <= a[1]) return [a];
  return ([[a[0], a[1], a[2], b[1]], [a[0], b[3], a[2], a[3]], [a[0], Math.max(a[1], b[1]), b[0], Math.min(a[3], b[3])], [b[2], Math.max(a[1], b[1]), a[2], Math.min(a[3], b[3])]] as Rect[])
    .filter(r => r[2] > r[0] && r[3] > r[1]);
}

/** The strips (css px: x0, y0, x1, y1) of the map in view (its first copy, `xs[0]`) that no picture holding `FILL_SOFT`
 * of the screen's pixels covers, the largest first. */
function bareStrips(st: MapState, xs: number[]): Rect[] {
  const { s, ox, oy } = st.cam, look = st.lookKey(), most = st.drawnDpr() * FILL_SOFT;
  let bare: Rect[] = [[Math.max(0, xs[0]), Math.max(0, oy), Math.min(st.cv.clientWidth, xs[0] + st.w * s), Math.min(st.cv.clientHeight, oy + st.h * s)]];
  for (const p of [st.floor, st.whole, ...st.rings, ...st.fills, st.last]) {
    if (!p || p.look !== look || p.t.w / (p.w * s) < most) continue;
    const r: Rect = [ox + p.x * s, oy + p.y * s, ox + (p.x + p.w) * s, oy + (p.y + p.h) * s];
    bare = bare.flatMap(a => without(a, r));
  }
  return bare.filter(r => r[2] > r[0] && r[3] > r[1]).sort((a, b) => (b[2] - b[0]) * (b[3] - b[1]) - (a[2] - a[0]) * (a[3] - a[1]));
}

/** Fill the strips of the map in view that are bare (more than `FILL_LEAST` of the screen), at once, in the frame that
 * finds them (the frame is shown after them, in the card's order): the largest `FILL_STRIPS`, into new textures, kept
 * in `MapState.fills` for `showMoved`. A strip a fill on the card covers is not bare; no more than `FILLS_ON_CARD`
 * draws wait on the card; whether any was drawn. */
export function fillBare(st: MapState, gpu: HeldGpu, xs: number[]): boolean {
  if (st.fillsOnCard >= FILLS_ON_CARD || !st.last) return false;
  const strips = bareStrips(st, xs), W = st.cv.clientWidth, H = st.cv.clientHeight;
  if (strips.reduce((t, r) => t + (r[2] - r[0]) * (r[3] - r[1]), 0) < FILL_LEAST * W * H) return false;
  const d = st.drawnDpr(), k = d * moveScale(st), grow = FILL_OVERLAP * Math.min(W, H), look = st.lookKey(), { s, ox, oy } = st.cam;
  const made: Pic[] = [];
  for (const r of strips.slice(0, FILL_STRIPS)) {
    const x0 = Math.max(0, r[0] - grow), y0 = Math.max(0, r[1] - grow), x1 = Math.min(W, r[2] + grow), y1 = Math.min(H, r[3] + grow);
    const t = sized(st, gpu, null, Math.max(1, Math.round((x1 - x0) * k)), Math.max(1, Math.round((y1 - y0) * k)), 'fill');
    const cam = { s, ox: ox - x0, oy: oy - y0 };
    drawInto(st, gpu, t, cam, k, d);
    made.push(picOf(t, cam, k, look));
  }
  st.fills.push(...made);
  for (const p of st.fills.splice(0, Math.max(0, st.fills.length - FILLS_KEPT))) dropPicture(st, gpu, p.t);
  st.fillsOnCard++;
  gpu.submit();
  gpu.done().then(() => { st.fillsOnCard--; });
  return true;
}
