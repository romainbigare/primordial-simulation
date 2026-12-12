// How the map is drawn as the view moves and as the world's frames blend, from what the card took (pace.ts): how soon, at
// what share of the screen's pixels, and how many keyframes. The functions only read.
import { FRAME_BUDGET_MS } from './pace';
import { between } from './between';
import type { MapState } from './map-state';
import type { Pic } from './map-types';

/** While the view moves (a pan, a pinch, a wheel: the last within `MOVE_REST_MS`), the last picture drawn is shown
 * moved and scaled as the camera did, at each frame (`showMoved`), and nothing heavy is begun on the card: no ground's
 * tile nor layer of its detail sent. On a card that draws a frame at the screen's pixels in `MOVE_DRAW_SHARE` of
 * `FRAME_BUDGET_MS` or less the map is drawn anew at each frame as it moves; on a slower one it is drawn anew
 * (`quick`), at the share of the screen's pixels the card draws in that share of the budget (`moveScale`), only where
 * the last picture does not cover the view as sharp as that (`coversView`: a zoom in past it, or a pan or a zoom out
 * that leaves much of the view bare), no oftener than every `MOVE_REDRAW_MS` unless the card is free. So a sharper picture is
 * never replaced by a softer one; the new one shows whole at once, as every picture does; once the view rests the map
 * is drawn anew. */
export const MOVE_REST_MS = 120, MOVE_DRAW_SHARE = 0.5;
const MOVE_REDRAW_MS = 250;

/** On a card so slow that a map drawn anew as the view moves takes it long even at `QUICK_SCALE` (a phone's, close in),
 * those maps come no more often than lets the card spend this share of the time on them (`moveRedrawMs`): the frames
 * shown moved between them, which a gesture waits on, find it free. */
const MOVE_CARD_SHARE = 0.25;

/** The least share of the screen's pixels along each axis a map drawn anew as the view moves is drawn at (`quick`,
 * `moveScale`): a sixteenth of the pixels, a sixteenth of the time; and where no picture shown moved covers the map in
 * view at least as sharp as it (a zoom out past the pictures of the area about the view), the map is drawn anew at
 * once. */
const QUICK_SCALE = 0.25;

/** While the world's frames blend (between.ts) the map is drawn by the numbers at up to `KEYS_MOST` keyframes of the
 * blend, as many as take the card no more than `KEY_BUDGET` of the blend's time (`keyCount`); the keyframes come in
 * over one another by an even fade of the picture (`nextFade`), whose length is the time to the next. */
const KEYS_MOST = 6, KEY_BUDGET = 0.25;

/** The share of the view's width (height) a picture may leave bare at each side and still count as covering it
 * (`coversView`): a pan shows the picture moved with a strip bare, which the pictures of the area about it fill softer
 * (`compose`), and a sharp picture is not given up for a softer one at the first pixel of it. */
const BARE_SHARE = 0.15;

/** Whether one of pictures `pics` of this look covers the map in view (its copies at `xs`, css px), but for up to
 * `BARE_SHARE` of the view bare at each side, holding at least `least` px of the screen a css px (by default as many
 * as a frame drawn anew as the view moves would, `moveScale`). */
export function coversView(st: MapState, pics: (Pic | null)[], xs: number[], least = st.drawnDpr() * moveScale(st)): boolean {
  const { s, ox, oy } = st.cam, look = st.lookKey();
  const x0 = Math.max(0, xs[0]), x1 = Math.min(st.cv.clientWidth, xs[0] + xs.length * st.w * s);
  const y0 = Math.max(0, oy), y1 = Math.min(st.cv.clientHeight, oy + st.h * s);
  const bx = BARE_SHARE * st.cv.clientWidth + 1, by = BARE_SHARE * st.cv.clientHeight + 1;
  return pics.some(p => p !== null && p.look === look && p.t.w / (p.w * s) >= least
    && ox + p.x * s <= x0 + bx && ox + (p.x + p.w) * s >= x1 - bx && oy + p.y * s <= y0 + by && oy + (p.y + p.h) * s >= y1 - by);
}

/** Whether the last picture, moved to the camera as the view rests, shows the view at least as sharp as a frame drawn
 * whole at `pace.share` of the screen's pixels would (and covers it, `coversView`): then that frame is not drawn, so the
 * screen never shows a softer picture of the view than it did, and the sharp picture (map-sharpen.ts) is begun at once.
 * Only where the map is drawn at fewer pixels than the screen's: elsewhere a frame drawn whole is the sharp one. */
export function keepsLast(st: MapState, xs: number[]): boolean {
  return st.pace.share < 1 && coversView(st, [st.last], xs, st.drawnDpr() * st.pace.share);
}

/** How many keyframes a blend has: as many as the card draws whole in `KEY_BUDGET` of the time it takes (at most
 * `KEYS_MOST`); one (the latest frame, come in over the frame before by an even fade) where the map is drawn at fewer
 * pixels than the screen's, or no draw has been timed yet. */
export function keyCount(st: MapState): number {
  if (st.pace.share < 1 || !st.pace.known) return 1;
  return Math.min(KEYS_MOST, Math.max(1, Math.floor((KEY_BUDGET * between.length()) / Math.max(st.pace.fullMs, 1))));
}

/** The share of the screen's pixels along each axis the map is drawn anew at as the view moves (`quick`): the most
 * at which the last frames timed would take the card `MOVE_DRAW_SHARE` of `FRAME_BUDGET_MS`, so a frame that follows
 * the view never waits long for it; no more than the screen's pixels, no less than `QUICK_SCALE` (also where none
 * was timed). */
export function moveScale(st: MapState): number {
  const fits = st.pace.known ? Math.sqrt((MOVE_DRAW_SHARE * FRAME_BUDGET_MS) / Math.max(st.pace.fullMs, 1e-9)) : 0;
  return Math.min(Math.max(fits, QUICK_SCALE), 1);
}

/** How often the map is drawn anew as the view moves (`quick`), ms: every `MOVE_REDRAW_MS`, or less often on a card
 * that would spend more than `MOVE_CARD_SHARE` of the time on it (`moveScale`, `Pace.fullMs`). */
export function moveRedrawMs(st: MapState): number {
  return Math.max(MOVE_REDRAW_MS, (st.pace.fullMs * moveScale(st) ** 2) / MOVE_CARD_SHARE);
}
