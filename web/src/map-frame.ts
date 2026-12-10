// One frame of the map: which kind to draw (the picture moved, drawn anew as the view moves, whole, or the sharp picture
// of a view at rest), the frame on the GPU, and what the 2D canvas draws over it.
import { HeldGpu } from './gpu';
import { schedule } from './schedule';
import { between } from './between';
import { detailHeld, detailSeen } from './detail';
import { spend, timed } from './cost';
import { FRAME_BUDGET_MS, FrameParts } from './pace';
import { MOVE_DRAW_SHARE, MOVE_REST_MS, coversView, moveRedrawMs, moveScale } from './map-policy';
import { viewOf } from './map-camera';
import { latitudeLines, scaleBar } from './map-overlay';
import { aroundSoon } from './map-rings';
import { betweenSoon, drawWhenMade, keyframe } from './map-clock';
import { fireTime, motionOf, drawMap } from './map-drawing';
import { present, showMoved, spare, stopPictures } from './map-pictures';
import { readClasses, readWindow } from './map-readback';
import { sharpenSoon } from './map-sharpen';
import { picOf } from './map-types';
import type { MapState } from './map-state';

/** The time the view rests before the map drawn at fewer pixels is drawn anew at the screen's own, ms. */
const REST_MS = 150;

/** Hold back what is sent to the card (the ground's tiles, the layers of its detail, the programs made ahead) while
 * the view moves (`held`), so the moved picture's frames find the card free; once it rests they are sent. */
function hold(st: MapState, held: boolean): void {
  if (st.land) st.land.tiles.held = held;
  detailHeld(held);
  st.gpu?.holdWarming(held);
}

/** Draw the map: on the GPU if it is due, and what lies over it. */
export function draw(st: MapState): void {
  if (!st.w) return;
  st.gesture.apply();
  const { ctx, cam, w } = st, d = st.dpr(), span = w * cam.s, W = st.cv.clientWidth, H = st.cv.clientHeight;
  // Once moved, a globe is drawn again east and west of itself, so panning round it shows no seam.
  const wrap = st.globe !== null && !st.fitted;
  if (wrap) cam.ox = (((cam.ox % span) - span) % span);
  const { s, ox, oy } = cam, xs: number[] = [ox];
  if (wrap) for (let x = ox + span; x < W; x += span) xs.push(x);
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.clearRect(0, 0, W, H);
  // While the sharp picture of this same view is being drawn or about to be (the world stepped or a tile came
  // meanwhile: the camera did not move), it is left to finish, and the frame stays due till it is whole (`sharpen`):
  // tiles that come one after another never keep the map from getting sharp.
  const viewed = st.viewKey(xs);
  const held = st.pace.share < 1 && !st.asked.length && (st.sharpening?.key === viewed || (st.resting && st.restOf === viewed));
  const now = performance.now(), moving = now - st.movedAt < MOVE_REST_MS && st.last?.look === st.lookKey();
  hold(st, moving);
  if (!held && st.gpuDue) between.unpin();
  if (held) { /* (stays due) */ } else if (st.gpu && st.gpuDue && moving) {
    // The view moves: on a fast card the map drawn anew whenever the card is free (`MOVE_DRAW_SHARE`); else the last
    // picture moved with it, over those of the area about it (the widest lowest) and of the whole map, at every
    // frame (a few textured rectangles: it does not wait for the card); the map drawn anew at `moveScale` once the
    // card is free, every `MOVE_REDRAW_MS`, or at once where none of them covers the view sharp enough (a zoom out
    // past them); and the map drawn anew once the view rests.
    const pics = [st.whole, ...[...st.rings].reverse(), st.last];
    const fast = st.pace.share >= 1 && st.pace.known && st.pace.fullMs <= MOVE_DRAW_SHARE * FRAME_BUDGET_MS;
    // (One drawn on its cadence goes though the card still draws the frames shown moved, which are cheap: so it comes
    // on a card that is never quite free as the view moves; but never before the last one drawn anew is whole.)
    const due = st.movedDrawn && (now - st.movedDrawAt >= moveRedrawMs(st) || (!st.gpu.busy && !coversView(st, pics, xs)));
    if (!st.gpu.busy && fast) { stopPictures(st); st.fade = st.fadeFrom = null; drawGpu(st, st.gpu, xs, st.drawnDpr(), 'whole'); }
    else if (due) { stopPictures(st); st.movedDrawAt = now; drawGpu(st, st.gpu, xs, st.drawnDpr(), 'quick'); }
    else showMoved(st, st.gpu, pics);
    schedule.cancel(st.moveTimer);
    st.moveTimer = schedule.after(st.movedAt + MOVE_REST_MS - now + 1, () => st.redraw());
  } else if (st.gpu && st.gpuDue && st.gpu.busy) {
    // A frame is sent only once the card has drawn the last, so frames never pile up in its queue; till then the
    // frame stays due and is drawn as soon as the card is free.
    if (!st.waitingCard) { st.waitingCard = true; st.gpu.idle().then(() => { st.waitingCard = false; st.redraw(); }); }
  } else if (st.gpu && st.gpuDue) {
    st.gpuDue = false;
    schedule.cancel(st.sharpTimer);
    st.resting = false;
    st.sharpening = null;
    // A view whose sharp picture is whole (the world stepped, a tile came: the camera did not move) is drawn sharp
    // again over it, so a playing world's map stays sharp on a slow card; else the frame is drawn whole first.
    // (A frame that draws with programs the last went without may cost far more than the last one timed: it is
    // drawn whole at fewer pixels first, and timed, as a frame after the ground's detail came is, `sendDetail`.)
    const again = st.pace.share < 1 && st.sharpOf === viewed && !st.asked.length && !st.wentWithout;
    timed('draw', () => (again ? sharpenSoon(st, xs, st.drawnDpr()) : drawGpu(st, st.gpu!, xs, st.drawnDpr())));
  }
  st.overlay?.(ctx, ox, oy, s);
  if (st.globe) latitudeLines(st, ox, oy, xs.length * span);
  for (const [i, col] of [[st.pick, '#fff'], [st.hover, '#000']] as const) {
    if (i < 0 || !st.looking || st.paint?.on()) continue;
    ctx.lineWidth = 1.5; ctx.strokeStyle = col;
    for (const x of xs) ctx.strokeRect(x + (i % w) * s - 0.5, oy + Math.floor(i / w) * s - 0.5, s + 1, s + 1);
  }
  scaleBar(st);
  const v = viewOf(st), key = [v.x, v.y, v.w, v.h, v.s].join();
  if (key !== st.seen) { st.seen = key; st.onView(v); }
}

/** The map on the GPU: the background, the live map or the map's squares (a copy at each of
 * `xs`, css px), the layer over them; and the map's classes if they were asked for. While frames take the GPU longer
 * than `FRAME_BUDGET_MS` the map is drawn at fewer pixels than the screen's and stretched onto it: the same picture,
 * softer, as every program chooses its detail by the screen's pixel; once the view rests it is drawn anew at the
 * screen's pixels (`sharpen`). A frame drawn as the view moves (`moving`) is neither sharpened nor followed by the
 * pictures about the view: a `quick` one at `moveScale`, not timed, comes in over what the screen showed; a `whole`
 * one as the view at rest (on a fast card, `MOVE_DRAW_SHARE`), shown at once. */
function drawGpu(st: MapState, gpu: HeldGpu, xs: number[], d: number, moving: 'quick' | 'whole' | null = null): void {
  const { cam: { s, ox, oy } } = st, W = st.gpuCv!.width, H = st.gpuCv!.height, quick = moving === 'quick';
  const r = quick ? moveScale(st) : st.pace.share, k = d * r, tw = Math.max(1, Math.round(W * r)), th = Math.max(1, Math.round(H * r));
  // (Drawn into a texture at the screen's pixels too, so a moving view can show it moved, `showMoved`.)
  const picture = spare(st, gpu, st.pictures, tw, th);
  const waiting: string[] = [];
  // (Its moving water is written beside it where it will be moved: a frame of a view at rest, at the screen's pixels.)
  const motion = moving === null && r >= 1 && st.land ? motionOf(st, gpu, picture) : null;
  keyframe(st);
  // (A frame drawn whole is timed on the card, one at a time: `time`.)
  const timer = quick || st.timing ? null : gpu.timer();
  if (timer) st.timing = true;
  const parts = timer ? new FrameParts(gpu) : null;
  gpu.begin();
  st.layer?.prepare(gpu, ox, oy, s, k, d, st.cv.clientWidth, st.cv.clientHeight, fireTime(), waiting);
  parts?.mark();
  // While a tile of the ground fades in, the map is drawn again at each frame; none fades where the card cannot
  // draw a frame at the screen's pixels in time (it would draw nothing but fades while tiles come).
  if (st.land) st.land.tiles.fades = r >= 1;
  const fading = st.land?.tiles.fading(performance.now()) ?? false;
  if (fading) st.invalidate();
  const p = drawMap(st, gpu, { into: picture, data: motion?.data, copies: motion?.copies }, xs, k, d, [tw, th], waiting);
  p.end();
  parts?.mark();
  if (st.layer) st.live.cover(gpu, st.layer, picture, motion?.data[0] ?? null);
  parts?.mark();
  st.last = picOf(picture, st.cam, k, st.lookKey(), motion);
  present(st, gpu, st.fadeFrom);
  st.fadeFrom = null;
  const squares = st.asked.length ? st.squares() : null;
  if (squares) readClasses(st, gpu, squares);
  if (st.windowAsk) readWindow(st, gpu);
  gpu.submit();
  if (timer) time(st, timer, r);
  if (quick) { st.movedDrawn = false; gpu.done().then(() => { st.movedDrawn = true; }); }
  if (moving) return;
  // The ground's detail is held only while the view is close enough to show it.
  detailSeen(st.cellM / (s * d));
  if (r < 1 && !fading && !waiting.length) {
    st.resting = true;
    st.restOf = st.viewKey(xs);
    st.sharpTimer = schedule.after(REST_MS, () => { st.resting = false; sharpenSoon(st, xs, d); });
  } else if (r >= 1 && !fading && !waiting.length) aroundSoon(st);
  drawWhenMade(st, gpu, waiting);
  betweenSoon(st);
}

/** Take the time of the frame `timer` timed (`drawGpu`, one at a time), drawn at `r` of the screen's pixels along
 * each axis: the share the next frames are drawn at is chosen by it (pace.ts). */
function time(st: MapState, timer: { end(): Promise<number | null> }, r: number): void {
  timer.end().then(ms => {
    st.timing = false;
    if (ms === null) return;
    spend('gpu', ms); spend('gpu n', 1);
    if (st.pace.time(ms, r, performance.now())) st.onScale();
  });
}
