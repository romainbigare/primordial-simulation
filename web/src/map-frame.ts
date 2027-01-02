// Look at the batch in flight, advance the world and plan, then, once it has landed, send the next: the work that waits
// (map-jobs.ts) and the screen where one is due, behind one fence. A queued screen keeps its textures until its fence lands;
// the next batch reads the latest view.
import { cameraSubmitted } from './map-pointer';
import { HeldGpu, SLOW_FENCE_MS, type Fence } from './gpu';
import { BOOK, frameAccounted, measured, spend, timed } from './cost';
import { type Screen } from './plate-choice';
import { placeKey } from './plate-store';
import type { Grid } from './plate-grid';
import { mirrorHeld, versionWantsFrame } from './map-season';
import { detailWaiting } from './detail';
import { latitudeLines, scaleBar } from './map-overlay';
import { refresh, betweenSoon, releaseGenerations, seasonDue } from './map-clock';
import { clearScreen, composeScreen, focusStep } from './map-compose';
import { landBatch, monthStep, sendWork } from './map-jobs';
import { batchNote } from './batch-log';
import { freshSlot, pendingMirror, planFor, screenOf } from './map-plan';
import { behind, behindSquares } from './map-version';
import { tileSquares } from './tree-tiles';
import { planOld } from './plate-queue';
import { moving, pace, viewOf } from './map-camera';
import type { MapState } from './map-state';

/** The first version must cover the view within one level of the requested detail. Later versions also need every plate of their mirror, and the moment from which they may show. */
function committable(st: MapState, g: Grid, sc: Screen): boolean {
  if (!st.versions.pending || performance.now() < st.versions.pending.from) return false;
  const shown = st.versions.shown !== null, mirror = shown ? pendingMirror(st, g) : [];
  return mirrorHeld(g, sc, shown, mirror, p => freshSlot(st, g, p) !== null, p => st.store.best(p));
}

/** The plan, made again where the camera moved or what it reads changed (a job landed, a version began or was shown, the ground came,
 * detail came): the plates to keep, those to draw, the ground and the detail they need. */
function replan(st: MapState, g: Grid, sc: Screen): void {
  const tiles = st.land?.tiles;
  const plan = st.plan;
  if (plan && !planOld(plan, sc) && !st.planDue && plan.arrivals === (tiles?.arrivals ?? 0) && plan.version === (st.versions.current?.id ?? 0)) {
    if (!st.versions.pending || !st.versions.shown) return;
    // At a fixed camera the focus field can cross a level on its own. The worker and the
    // atomic swap must wait on the same windows, including the final step of a focus change.
    const mirror = pendingMirror(st, g);
    if (mirror.length === plan.mirror.size && mirror.every(p => plan.mirror.has(placeKey(p)))) return;
  }
  st.planDue = false;
  // Camera changes invalidate through the input path. Planning alone does not change any pixels.
  st.plan = planFor(st, g, sc);
}

/** Give the GPU's canvas the screen's size in the map's pixels. A canvas that is resized is cleared: it is done only in
 * the frame that draws the new picture, after the previous screen landed. */
function sizeCanvas(st: MapState, sc: Screen): void {
  const cv = st.gpuCv;
  if (!cv) return;
  const width = Math.round(sc.w * sc.dpr), height = Math.round(st.cv.clientHeight * sc.dpr);
  if (cv.width === width && cv.height === height) return;
  timed(BOOK.frame.resize, () => {
    if (cv.width !== width) cv.width = width;
    if (cv.height !== height) cv.height = height;
  });
  st.dirty = true;
}

/** The plates part of a frame: land the batch, begin and show versions, plan, send the next batch. */
function plates(st: MapState, gpu: HeldGpu, g: Grid): void {
  const { versions, store } = st, now = performance.now();
  timed(BOOK.frame.look, () => gpu.tick());
  spend(BOOK.frame.behind, gpu.behind());
  timed(BOOK.frame.monthStep, () => monthStep(st));
  if (gpu.lost()) return;
  landBatch(st, now);
  refresh(st);
  const sc = screenOf(st, g);
  const hadShown = !!versions.shown;
  // Reuse both the focus field and its protected slots on polling and animation-only frames.
  if (hadShown && (!st.sharp.field || st.sharp.moving() || st.focusRevision !== store.revision || planOld(st.plan, sc))) {
    focusStep(st, g, sc, now);
    st.focusRevision = store.revision;
  }
  timed(BOOK.frame.plan, () => replan(st, g, sc));
  const shown = timed(BOOK.frame.commit, () => {
    let swapped = false, changed = false;
    if (!versions.fading() && committable(st, g, sc)) {
      spend(BOOK.commit, now - versions.pending!.at); spend(`${BOOK.commit} n`, 1);
      swapped = versions.commit(now); changed = true;
      st.catchup.shown(now);
    }
    if (versions.fading() && versions.endFade(now)) swapped = true;
    if (swapped) {
      store.swap();
      // (Under the boxes of a version of places the plates it did not wait for show on till drawn anew; a version of the whole map leaves none of the month before.)
      if (versions.shown!.boxes) store.outdate(g, versions.shown!.boxes, versions.shown!.id); else store.retire(s => behind(g, s, versions.shown!));
      const trees = st.layer?.tiles.store;
      if (trees) { trees.swap(); trees.retire(s => behindSquares(tileSquares(g, s.at), s.version, versions.shown!)); }
    }
    if (changed || swapped) { releaseGenerations(st); st.planDue = true; }
    return changed || swapped;
  });
  if (shown) {
    // (What waited for this version begins its own in the same frame, so its plates are in this frame's batch: a scrape follows the finger.)
    refresh(st);
    if (versions.shown) focusStep(st, g, sc, now);
    timed(BOOK.frame.plan, () => replan(st, g, sc));
    st.dirty = true;
  }
  const seasonChanged = st.season.update(st.land, st.layer, st.versions.current?.cover ?? null);
  if (versions.fading() || seasonChanged) st.dirty = true;
  if (st.sent) return;
  if (submitFrame(st, gpu, g, sc, now)) {
    st.beat.submitted(st.sent!.fence);
    cameraSubmitted();
  }
}

/** Make the batch of the frame of `now`: the work that waits, then the screen where one is due, and one fence behind it. Whether a picture of the map was submitted; report input delivery only once the frame's commands have flushed. */
function submitFrame(st: MapState, gpu: HeldGpu, g: Grid, sc: Screen, now: number): boolean {
  const { versions } = st, began = performance.now(), speed = pace(st);
  const last = st.submittedView, { ox, oy, s } = st.cam;
  // Includes the temporary camera offset of a shaking ground, and its return to rest.
  const moved = !last || last.ox !== ox || last.oy !== oy || last.s !== s;
  // Size the canvas first, so a resize and the screen drawn at it share the batch.
  if (versions.shown) sizeCanvas(st, sc);
  const work = timed(BOOK.frame.support, () => sendWork(st, gpu, speed, now));
  const screen = st.dirty || !!(versions.shown && moved);
  if (screen) {
    st.dirty = false;
    gpu.begin();
    gpu.sample('map screen', () => {
      if (!versions.shown) { st.beat.clear(); clearScreen(gpu); return; }
      const start = performance.now();
      composeScreen(st, gpu, g, sc);
      st.beat.composeMs = performance.now() - start;
      measured(BOOK.compose, st.beat.composeMs);
    }, (_, ms) => {
      if (st.beat.visible.size) st.beat.pace.time(ms, performance.now());
    });
  }
  if (!screen && !work.kinds.length) return false;
  // (A thread that waits in the submit, as an iPhone's does while its card is busy, waits for the card: that time is the card's.)
  const made = performance.now(), fence = timed('map batch submit ms', () => gpu.submit());
  spend(BOOK.batch.sent, 1);
  const at = performance.now();
  st.sent = { ...work, fence, frame: st.frames, at: now, allowed: st.budget.landingMs(speed, work.awaited), due: st.budget.frameMs(speed), thread: made - began, screen, note: batchNote(st, at - now, screen) };
  if (!screen || !versions.shown) return false;
  if (moved) {
    st.submittedView = { ...st.cam };
    st.overlayDirty = true;
  }
  return true;
}

/** One wake-up for a stalled submission even if new input draws several frames while it waits. */
const waking = new WeakSet<Fence>();
function stalledOn(st: MapState): boolean {
  const fence = st.sent?.fence;
  if (!fence || fence.ms() < SLOW_FENCE_MS || st.month.running() || st.gesture.size) return false;
  if (!waking.has(fence)) {
    waking.add(fence);
    void fence.done().then(() => {
      if (st.sent?.fence === fence) st.scheduleFrame();
    });
  }
  return true;
}

/** Whether a frame is wanted after this one: a batch is in flight (its fence is looked at next frame), the screen is not composed
 * yet, something waits to be sent, or a version is not yet shown or a fade runs. */
function wantsFrame(st: MapState): boolean {
  if (st.gpu?.lost()) return st.month.running();
  if (stalledOn(st)) return false;
  const tiles = st.land?.tiles, plan = st.plan;
  const toDraw = plan?.queue.some(w => !w.held && w.ready) ?? false;
  return st.sent !== null || st.dirty || st.planDue || (plan !== null && planOld(plan, plan.sc)) || st.drawing !== null || toDraw || st.month.running() || versionWantsFrame({ pending: st.versions.pending !== null, fading: st.versions.fading(), due: seasonDue(st) }) || st.sharp.moving() || detailWaiting() || st.live.toSend()
    || st.asked.length > 0 || st.windowAsk !== null || (tiles?.waiting() ?? false);
}

/** Draw the map: the plates on the GPU if there is one, and what lies over it on the 2D canvas. */
export function draw(st: MapState): void {
  if (!st.w) return;
  const began = performance.now();
  st.gesture.apply();
  st.frames++;
  const { ctx, cam, w } = st, d = st.dpr(), span = w * cam.s, W = st.cv.clientWidth, H = st.cv.clientHeight;
  // Once moved, a globe is drawn again east and west of itself, so panning round it shows no seam.
  const wrap = st.globe !== null && !st.fitted;
  if (wrap) cam.ox = (((cam.ox % span) - span) % span);
  st.motion.note(performance.now(), cam, W, H, wrap ? st.w : 0);
  // (The camera stands shaken for this frame alone: what reads it below draws the world moved, and the gesture's own camera is whole again after.)
  const [dx, dy] = st.shake();
  cam.ox += dx; cam.oy += dy;
  // Consume a due refresh in this frame, including a frame already requested for a fence.
  st.ticks.run(performance.now());
  if (st.gpu && st.grid) timed(BOOK.frame.draw, () => plates(st, st.gpu!, st.grid!));
  const { ox, oy, s } = st.submittedView ?? cam, xs: number[] = [ox];
  const shownSpan = w * s;
  if (wrap) for (let x = ox + shownSpan; x < W; x += shownSpan) xs.push(x);
  if (st.overlayDirty) timed(BOOK.frame.overlay, () => {
    st.overlayDirty = false;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const mesh = st.terrain.shown;
    st.overlay?.(ctx, ox, oy, s, mesh);
    if (st.globe) latitudeLines(st, ox, oy, xs.length * shownSpan, s);
    for (const [i, col] of [[st.pick, '#fff'], [st.hover, '#000']] as const) {
      if (i < 0 || !st.looking || st.paint?.on()) continue;
      ctx.lineWidth = 1.5; ctx.strokeStyle = col;
      for (const x of xs) {
        const left = x + (i % w) * s, top = oy + Math.floor(i / w) * s;
        if (!mesh) { ctx.strokeRect(left - 0.5, top - 0.5, s + 1, s + 1); continue; }
        ctx.beginPath();
        for (const edge of [0, 1]) {
          for (let j = 0; j <= mesh.cols; j++) {
            const px = left + s * (edge ? 1 - j / mesh.cols : j / mesh.cols);
            ctx.lineTo(px, mesh.row(px, top + edge * s));
          }
        }
        ctx.closePath(); ctx.stroke();
      }
    }
    scaleBar(st, s);
  });
  cam.ox -= dx; cam.oy -= dy;
  const v = viewOf(st), key = [v.x, v.y, v.w, v.h, v.s].join();
  if (key !== st.seen) { st.seen = key; st.onView(v); }
  if (wantsFrame(st) || moving(st) && st.gesture.size > 0) st.scheduleFrame();
  betweenSoon(st);
  frameAccounted(performance.now() - began);
}
