// Poll the two GPU slots, advance the world and plan, then submit at most one supporting job and one screen.
// A queued screen keeps its textures until its fence lands; when it is free, new work reads the latest view.
import { cameraSubmitted } from './map-pointer';
import { HeldGpu, SLOW_FENCE_MS, type Fence } from './gpu';
import { BOOK, measured, spend, timed } from './cost';
import { immediatePlate, type Screen } from './plate-choice';
import { placeKey } from './plate-store';
import type { Grid } from './plate-grid';
import { mirrorOf, mirrorHeld, versionWantsFrame } from './map-season';
import { detailWaiting } from './detail';
import { latitudeLines, scaleBar } from './map-overlay';
import { refresh, waterLive, betweenSoon, releaseGenerations, seasonDue } from './map-clock';
import { clearScreen, composeScreen, focusStep } from './map-compose';
import { landJob, monthStep, sendJob } from './map-jobs';
import { freshSlot, planFor, screenOf } from './map-plan';
import { behind, behindSquares } from './map-version';
import { tileSquares } from './tree-tiles';
import { planOld } from './plate-queue';
import { moving, viewOf } from './map-camera';
import type { MapState } from './map-state';

/** The first version must cover the view within one level of the requested detail. Later versions also need every plate in the visible mirror. */
function committable(st: MapState, g: Grid, sc: Screen): boolean {
  if (!st.versions.pending) return false;
  const shown = st.versions.shown !== null, mirror = shown ? mirrorOf(g, st.sharp.field) : [];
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
    const mirror = mirrorOf(g, st.sharp.field);
    if (mirror.length === plan.mirror.size && mirror.every(p => plan.mirror.has(placeKey(p)))) return;
  }
  st.planDue = false;
  // Camera changes invalidate through the input path. Planning alone does not change any pixels.
  st.plan = planFor(st, g, sc);
}

/** Only the final canvas changes resolution. Resize it after the previous screen lands and draw
 * its replacement in the same frame. A settled view gets one final full-resolution picture. */
function presentation(st: MapState, sc: Screen, moved: boolean): Screen {
  const cv = st.gpuCv;
  if (!cv) return sc;
  if (!st.job && !st.gesture.size && !st.versions.pending && !st.sharp.moving() && !st.live.need.moves && !moved && !st.dirty) st.density.reset();
  // Earth detail is evaluated at the display grid even during a pinch.
  const direct = st.land && st.versions.shown?.look.startsWith('earth,');
  const dpr = direct ? st.earthDpr() : st.density.dpr(sc.dpr), width = Math.round(sc.w * dpr), height = Math.round(sc.h * dpr);
  if (cv.width !== width || cv.height !== height) {
    timed(BOOK.frame.resize, () => {
      if (cv.width !== width) cv.width = width;
      if (cv.height !== height) cv.height = height;
    });
    st.dirty = true;
  }
  return dpr === sc.dpr ? sc : { ...sc, dpr };
}

/** The plates part of a frame: land the job, begin and show versions, plan, compose, send the next job. */
function plates(st: MapState, gpu: HeldGpu, g: Grid): void {
  const { versions, store } = st, now = performance.now();
  timed(BOOK.frame.look, () => gpu.tick());
  spend(BOOK.frame.behind, gpu.behind());
  if (st.budget.frame(now, !!(st.screenFence || st.job))) spend('frame deadline misses', 1);
  timed(BOOK.frame.monthStep, () => monthStep(st));
  if (gpu.lost()) return;
  if (st.screenFence?.landed()) {
    const elapsed = st.screenFence.ms();
    if (st.beat.composeMs !== null) {
      st.landedComposition = st.composed;
      st.beat.screens.landed(now, st.beat.composeMs, st.beat.submitMs, elapsed);
    }
    // Count a submitted screen once, regardless of how many polls waited for it.
    st.beat.pace.pressure(now, st.beat.visible.size > 0 && waterLive(st), st.beat.submitMs, elapsed,
      st.cellM / (st.submittedView?.s ?? st.cam.s), st.beat.composeMs);
    if (st.submittedView && !(st.land && versions.shown?.look.startsWith('earth,'))) st.density.landed(elapsed);
    spend('fence map screen ms', elapsed);
    spend('fence map screen n', 1);
    st.screenFence = null;
  }
  landJob(st);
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
    }
    if (versions.fading() && versions.endFade(now)) swapped = true;
    if (swapped) {
      store.swap(); store.retire(s => behind(g, s, versions.shown!));
      const trees = st.layer?.tiles.store;
      if (trees) { trees.swap(); trees.retire(s => behindSquares(tileSquares(g, s.at), s.version, versions.shown!)); }
    }
    if (changed || swapped) { releaseGenerations(st); st.planDue = true; }
    return changed || swapped;
  });
  if (shown) {
    if (versions.shown) focusStep(st, g, sc, now);
    timed(BOOK.frame.plan, () => replan(st, g, sc));
    st.dirty = true;
  }
  const seasonChanged = st.season.update(st.land, st.layer, st.versions.current?.cover ?? null);
  if (versions.fading() || seasonChanged) st.dirty = true;
  if (st.screenFence) return;
  if (gpu.batch(() => submitFrame(st, gpu, g, sc))) {
    st.beat.submitted(st.screenFence);
    cameraSubmitted();
  }
}

/** A support job and its following screen share a batch and keep independent timing. Report input delivery only after the frame's commands have flushed. */
function submitFrame(st: MapState, gpu: HeldGpu, g: Grid, sc: Screen): boolean {
  const { versions } = st;
  const last = st.submittedView, { ox, oy, s } = st.cam;
  // Includes the temporary camera offset of a shaking ground, and its return to rest.
  const moved = !last || last.ox !== ox || last.oy !== oy || last.s !== s;
  // Plan the final canvas first, so a resize shares the same budget as a camera change.
  const output = versions.shown ? presentation(st, sc, moved) : sc;
  const screenPending = st.dirty || !!(versions.shown && moved);
  if (!st.job) st.job = timed(BOOK.frame.support, () => sendJob(st, gpu, screenPending));
  if (!st.dirty && !(versions.shown && moved)) return false;
  st.dirty = false;
  gpu.begin();
  st.screenFence = gpu.sample('map screen', () => {
    if (versions.shown) {
      const start = performance.now();
      composeScreen(st, gpu, g, output, sc);
      st.beat.composeMs = performance.now() - start;
      measured(BOOK.compose, st.beat.composeMs);
    } else { st.beat.clear(); clearScreen(gpu); }
    return timed('map screen submit ms', () => gpu.submit());
  }, (_, ms) => {
    if (st.beat.visible.size) st.beat.pace.time(ms, performance.now());
  });
  if (versions.shown) {
    if (moved) {
      st.submittedView = { ox, oy, s };
      st.overlayDirty = true;
    }
    return true;
  }
  return false;
}

/** One wake-up for a stalled submission even if new input draws several frames while it waits. */
const waking = new WeakSet<Fence>();
function stalledOn(st: MapState): boolean {
  const fence = st.screenFence ?? st.job?.fence;
  if (!fence || fence.ms() < SLOW_FENCE_MS || st.month.running() || st.gesture.size) return false;
  if (!waking.has(fence)) {
    waking.add(fence);
    void fence.done().then(() => {
      if (st.screenFence === fence || st.job?.fence === fence) st.scheduleFrame();
    });
  }
  return true;
}

/** Whether a frame is wanted after this one: a job is in flight (its fence is looked at next frame), the screen is not composed
 * yet, something waits to be sent, or a version is not yet shown or a fade runs. */
function wantsFrame(st: MapState): boolean {
  if (st.gpu?.lost()) return st.month.running();
  if (stalledOn(st)) return false;
  const tiles = st.land?.tiles, plan = st.plan;
  const blocked = st.budget.speculationWait(performance.now()) !== Infinity;
  const toDraw = plan?.queue.some(w => !w.held && w.ready && (!blocked || immediatePlate(st.grid!, plan.sc, w.at, plan.mirror.has(placeKey(w.at))))) ?? false;
  return st.screenFence !== null || st.job !== null || st.dirty || st.planDue || (plan !== null && planOld(plan, plan.sc)) || (st.drawing !== null && !blocked) || toDraw || st.month.running() || versionWantsFrame({ pending: st.versions.pending !== null, fading: st.versions.fading(), due: seasonDue(st) }) || st.sharp.moving() || detailWaiting() || st.live.toSend()
    || st.asked.length > 0 || st.windowAsk !== null || (tiles?.waiting() ?? false);
}

/** Draw the map: the plates on the GPU if there is one, and what lies over it on the 2D canvas. */
export function draw(st: MapState): void {
  if (!st.w) return;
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
    st.overlay?.(ctx, ox, oy, s);
    if (st.globe) latitudeLines(st, ox, oy, xs.length * shownSpan, s);
    for (const [i, col] of [[st.pick, '#fff'], [st.hover, '#000']] as const) {
      if (i < 0 || !st.looking || st.paint?.on()) continue;
      ctx.lineWidth = 1.5; ctx.strokeStyle = col;
      for (const x of xs) ctx.strokeRect(x + (i % w) * s - 0.5, oy + Math.floor(i / w) * s - 0.5, s + 1, s + 1);
    }
    scaleBar(st, s);
  });
  cam.ox -= dx; cam.oy -= dy;
  const v = viewOf(st), key = [v.x, v.y, v.w, v.h, v.s].join();
  if (key !== st.seen) { st.seen = key; st.onView(v); }
  if (wantsFrame(st) || moving(st) && st.gesture.size > 0) st.scheduleFrame();
  betweenSoon(st);
}
