// One frame of the map, the same moving or at rest: look at the fence of the job in flight and land it; send the uploads that came
// (ground tiles, detail layers: map-jobs.ts `sendUpload`); choose and compose the screen from the plates resident (plate-compose.ts),
// flush; send the draws wanted (`sendDraw`), at most one job in all; then what the 2D canvas draws over it. The composed frame waits
// behind at most one job; no timer polls the card, no job is held back and the moving view has no path of its own: only the budget's
// target differs, with the camera's speed (`pace`, job-budget.ts `JobBudget`).
import { HeldGpu } from './gpu';
import { BOOK, spend, timed } from './cost';
import type { Screen } from './plate-choice';
import type { Grid } from './plate-grid';
import { mirrorOf, mirrorHeld, versionWantsFrame } from './map-season';
import { detailWaiting } from './detail';
import { latitudeLines, scaleBar } from './map-overlay';
import { refresh, betweenSoon, releaseGenerations, seasonDue } from './map-clock';
import { clearScreen, composeScreen, focusStep } from './map-compose';
import { landJob, monthStep, sendDraw, sendUpload } from './map-jobs';
import { freshSlot, planFor, screenOf } from './map-plan';
import { behind, behindSquares } from './map-version';
import { tileSquares } from './tree-tiles';
import { planOld } from './plate-queue';
import { moving, viewOf } from './map-camera';
import type { MapState } from './map-state';

/** Whether the pending version is whole: it holds its mirror, the plates the screen composes from now and the roots (map-season.ts `mirrorHeld`). */
function committable(st: MapState, g: Grid, sc: Screen): boolean {
  if (!st.versions.pending) return false;
  const shown = st.versions.shown !== null, mirror = shown ? mirrorOf(g, st.sharp.field) : [];
  return mirrorHeld(g, sc, shown, mirror, p => freshSlot(st, g, p) !== null, p => st.store.best(p));
}

/** The plan, made again where the camera moved or what it reads changed (a job landed, a version began or was shown, the ground came,
 * detail came): the plates to keep, those to draw, the ground and the detail they need. */
function replan(st: MapState, g: Grid, sc: Screen): void {
  const tiles = st.land?.tiles;
  if (!planOld(st.plan, sc) && !st.planDue && st.plan?.arrivals === (tiles?.arrivals ?? 0) && st.plan?.version === (st.versions.current?.id ?? 0)) return;
  st.planDue = false;
  st.plan = planFor(st, g, sc);
  st.dirty = true;
}

/** The plates part of a frame: land the job, begin and show versions, plan, compose, send the next job. */
function plates(st: MapState, gpu: HeldGpu, g: Grid): void {
  const { versions, store } = st, now = performance.now();
  timed(BOOK.frame.look, () => gpu.tick());
  spend(BOOK.frame.behind, gpu.behind());
  timed(BOOK.frame.budget, () => st.budget.frame(now));
  timed(BOOK.frame.land, () => landJob(st));
  timed(BOOK.frame.month, () => monthStep(st));
  if (st.job === null) st.job = timed(BOOK.frame.upload, () => sendUpload(st, gpu));
  timed(BOOK.frame.refresh, () => refresh(st));
  const sc = timed(BOOK.frame.screen, () => screenOf(st, g));
  if (versions.shown) timed(BOOK.frame.focus, () => focusStep(st, g, sc, now));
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
  if (shown) timed(BOOK.frame.plan, () => replan(st, g, sc));
  const turned = timed(BOOK.frame.season, () => st.season.update(st.land, st.layer, st.versions.current?.cover ?? null));
  timed(BOOK.frame.gate, () => { if (versions.fading() || turned || st.season.moving()) st.dirty = true; });
  if (st.dirty && versions.shown) { timed(BOOK.compose, () => composeScreen(st, gpu, g, sc)); timed(BOOK.frame.sent, () => gpu.submit()); st.dirty = false; }
  else if (!versions.shown) timed(BOOK.frame.clear, () => clearScreen(gpu));
  if (st.job === null) st.job = timed(BOOK.frame.send, () => sendDraw(st, gpu, st.plan));
}

/** Whether a frame is wanted after this one: a job is in flight (its fence is looked at next frame), the screen is not composed
 * yet, something waits to be sent, or a version is not yet shown or a fade runs. */
function wantsFrame(st: MapState): boolean {
  const tiles = st.land?.tiles, plan = st.plan;
  const toDraw = plan?.queue.some(w => !w.held && w.ready) ?? false;
  return st.job !== null || st.dirty || st.planDue || (plan !== null && planOld(plan, plan.sc)) || st.drawing !== null || toDraw || st.month.running() || versionWantsFrame({ pending: st.versions.pending !== null, fading: st.versions.fading(), due: seasonDue(st) }) || st.sharp.moving() || detailWaiting() || st.live.toSend()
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
  const { ox, oy, s } = cam, xs: number[] = [ox];
  if (wrap) for (let x = ox + span; x < W; x += span) xs.push(x);
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (st.gpu && st.grid) timed(BOOK.frame.draw, () => plates(st, st.gpu!, st.grid!));
  st.overlay?.(ctx, ox, oy, s);
  if (st.globe) latitudeLines(st, ox, oy, xs.length * span);
  for (const [i, col] of [[st.pick, '#fff'], [st.hover, '#000']] as const) {
    if (i < 0 || !st.looking || st.paint?.on()) continue;
    ctx.lineWidth = 1.5; ctx.strokeStyle = col;
    for (const x of xs) ctx.strokeRect(x + (i % w) * s - 0.5, oy + Math.floor(i / w) * s - 0.5, s + 1, s + 1);
  }
  scaleBar(st);
  cam.ox -= dx; cam.oy -= dy;
  const v = viewOf(st), key = [v.x, v.y, v.w, v.h, v.s].join();
  if (key !== st.seen) { st.seen = key; st.onView(v); }
  if (wantsFrame(st) || moving(st) && st.gesture.size > 0) st.redraw();
  betweenSoon(st);
}
