// One frame of the map: which kind to draw (the picture moved, drawn anew as the view moves, whole, or the sharp picture
// of a view at rest), the frame on the GPU, and what the 2D canvas draws over it.
import { HeldGpu } from './gpu';
import { schedule } from './schedule';
import { between } from './between';
import { detailHeld, detailRetain, detailSeen } from './detail';
import { spend, timed } from './cost';
import { FRAME_BUDGET_MS, FrameParts } from './pace';
import { MOVE_DRAW_SHARE, MOVE_REST_MS, coversView, keepsLast, moveRedrawMs, moveScale } from './map-policy';
import { viewOf } from './map-camera';
import { latitudeLines, scaleBar } from './map-overlay';
import { aroundSoon, aroundWhileMoving, ensureFloor } from './map-rings';
import { betweenSoon, drawWhenMade, keyframe } from './map-clock';
import { fireTime, motionOf, drawMap } from './map-drawing';
import { present, showMoved, spare, stopPictures } from './map-pictures';
import { readClasses, readWindow } from './map-readback';
import { fillBare } from './map-fill';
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

/** Draw the sharp picture of the view once it has rested `REST_MS` (a view that moves again meanwhile is not drawn
 * sharp); the frame stays due, and its picture is left to finish, till then (`draw`'s `held`). The pictures about the
 * view (the floor and the whole map first) are drawn meanwhile (`aroundSoon`). */
function sharpenOnceResting(st: MapState, xs: number[], d: number): void {
  aroundSoon(st);
  st.resting = true;
  st.restOf = st.viewKey(xs);
  st.sharpTimer = schedule.after(REST_MS, () => { st.resting = false; sharpenSoon(st, xs, d); });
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
  if (!st.sharpening) detailRetain(false);
  if (!held && st.gpuDue) between.unpin();
  if (held) { /* (stays due) */ } else if (st.gpu && st.gpuDue && moving) {
    // The view moves: on a fast card the map drawn anew whenever the card is free (`MOVE_DRAW_SHARE`); else the last
    // picture moved with it, over those of the area about it (the widest lowest) and of the whole map, at every
    // frame (a few textured rectangles: it does not wait for the card); the map drawn anew at `moveScale` only where
    // the last picture no longer covers the view sharp enough (a zoom out or in, a long pan: map-policy.ts `coversView`),
    // so a sharp picture is not given up for a softer one; and the map drawn anew once the view rests.
    const fast = st.pace.share >= 1 && st.pace.known && st.pace.fullMs <= MOVE_DRAW_SHARE * FRAME_BUDGET_MS;
    // (One drawn where the last picture does not cover the view sharp enough (the pictures about it only fill what it
    // leaves bare) goes on its cadence though the card still draws the frames shown moved, which are cheap: so it comes
    // on a card that is never quite free as the view moves; but never before the last one drawn anew is whole.)
    const due = st.movedDrawn && !coversView(st, [st.last], xs) && (now - st.movedDrawAt >= moveRedrawMs(st) || !st.gpu.busy);
    if (!st.gpu.busy && fast) { stopPictures(st); st.fade = st.fadeFrom = null; drawGpu(st, st.gpu, xs, st.drawnDpr(), 'whole'); }
    else if (due) { stopPictures(st); st.movedDrawAt = now; drawGpu(st, st.gpu, xs, st.drawnDpr(), 'quick'); }
    else {
      // (The floor is there at once if it is not; the strips bare of any sharp enough picture are drawn at once, `fillBare`,
      // and shown under the last; where none is, a tile of the whole map's picture, if it is not drawn: `aroundWhileMoving`.)
      ensureFloor(st, st.gpu);
      if (!fillBare(st, st.gpu, xs)) aroundWhileMoving(st, st.gpu);
      showMoved(st, st.gpu);
    }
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
    // (A view that just came to rest after a move keeps the last picture moved, where that shows it as sharp as the frame
    // drawn whole would: it is drawn sharp once it rests, with no softer picture between. Where a card read of the map
    // is asked for, the frame is drawn.)
    const kept = !again && !st.asked.length && !st.windowAsk && !st.wentWithout && keepsLast(st, xs);
    timed('draw', () => {
      if (again) sharpenSoon(st, xs, st.drawnDpr());
      else if (kept) {
        // (The strips the kept picture leaves bare are drawn now, as the view moved: it stays with no flat colour till it is sharp.)
        if (fillBare(st, st.gpu!, xs)) showMoved(st, st.gpu!);
        detailSeen(st.cellM / (s * st.drawnDpr())); sharpenOnceResting(st, xs, st.drawnDpr()); betweenSoon(st);
      }
      else drawGpu(st, st.gpu!, xs, st.drawnDpr());
    });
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
  ensureFloor(st, gpu);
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
  if (r < 1 && !waiting.length) sharpenOnceResting(st, xs, d);
  else if (r >= 1 && !waiting.length) aroundSoon(st);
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
