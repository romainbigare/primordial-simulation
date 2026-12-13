// One frame of the map, the same moving or at rest: look at the fence of the job in flight and land it; send the uploads that came
// (ground tiles, detail layers: map-jobs.ts `sendUpload`); choose and compose the screen from the plates resident (plate-compose.ts),
// flush; send the draws wanted (`sendDraw`), at most one job in all; then what the 2D canvas draws over it. The composed frame waits
// behind at most one job; no timer polls the card, no job is held back and the moving view has no path of its own: only the budget's
// target differs (`moving`, job-budget.ts `JobBudget`).
import { HeldGpu } from './gpu';
import { BOOK, spend, timed } from './cost';
import { cover, choose, type Screen } from './plate-choice';
import type { Grid } from './plate-grid';
import { detailWaiting } from './detail';
import { latitudeLines, scaleBar } from './map-overlay';
import { refresh, betweenSoon, releaseGenerations } from './map-clock';
import { clearScreen, composeScreen } from './map-compose';
import { landJob, monthStep, sendDraw, sendUpload } from './map-jobs';
import { freshSlot, pinsOf, planFor, screenOf } from './map-plan';
import { moving, viewOf } from './map-camera';
import { SWAP_FADE_MS } from './map-version';
import type { MapState } from './map-state';

/** Whether the plan is made anew for screen `sc`: it was made for another camera or size. */
function planStale(st: MapState, sc: Screen): boolean {
  const was = st.plan?.sc;
  return !was || was.cam.s !== sc.cam.s || was.cam.ox !== sc.cam.ox || was.cam.oy !== sc.cam.oy || was.w !== sc.w || was.h !== sc.h || was.dpr !== sc.dpr;
}

/** Whether the pending version is whole in view: every cell has a source of it at most one level too soft (the plates drawn aside, and those kept that it does not draw again). */
function committable(st: MapState, g: Grid, sc: Screen): boolean {
  const pending = st.versions.pending;
  if (!pending) return false;
  const c = cover(g, sc, choose(g, sc, p => (st.versions.shown ? freshSlot(st, g, p) : st.store.best(p))));
  return c.uncoveredPx === 0 && c.softPx[2] + c.softPx[3] === 0;
}

/** The plan, made again where the camera moved or what it reads changed (a job landed, a version began or was shown, the ground came,
 * detail came): the plates to keep, those to draw, the ground and the detail they need. */
function replan(st: MapState, g: Grid, sc: Screen): void {
  const tiles = st.land?.tiles;
  if (!planStale(st, sc) && !st.planDue && st.plan?.arrivals === (tiles?.arrivals ?? 0) && st.plan?.version === (st.versions.current?.id ?? 0)) return;
  st.planDue = false;
  st.pins = pinsOf(g, sc);
  st.plan = planFor(st, g, sc, performance.now());
  st.dirty = true;
}

/** The plates part of a frame: land the job, begin and show versions, plan, compose, send the next job. */
function plates(st: MapState, gpu: HeldGpu, g: Grid): void {
  const { versions, store } = st, now = performance.now();
  timed(BOOK.frame.look, () => gpu.tick());
  spend(BOOK.frame.behind, gpu.behind());
  st.budget.frame(now);
  landJob(st);
  monthStep(st);
  if (st.job === null) st.job = sendUpload(st, gpu);
  refresh(st);
  const sc = screenOf(st, g);
  timed(BOOK.frame.plan, () => replan(st, g, sc));
  const shown = timed(BOOK.frame.commit, () => {
    let swapped = false, changed = false;
    if (!versions.fading() && committable(st, g, sc)) {
      spend(BOOK.commit, now - versions.pending!.at); spend(`${BOOK.commit} n`, 1);
      swapped = versions.commit(now, SWAP_FADE_MS); changed = true;
    }
    if (versions.fading() && versions.endFade(now, moving(st))) swapped = true;
    if (swapped) store.swap();
    if (changed || swapped) { releaseGenerations(st); st.planDue = true; }
    return changed || swapped;
  });
  if (shown) timed(BOOK.frame.plan, () => replan(st, g, sc));
  if (versions.fading()) st.dirty = true;
  if (st.dirty && versions.shown) { timed(BOOK.compose, () => composeScreen(st, gpu, g, sc)); gpu.submit(); st.dirty = false; }
  else if (!versions.shown) clearScreen(gpu);
  if (st.job === null) st.job = sendDraw(st, gpu, st.plan);
}

/** Whether a frame is wanted after this one: a job is in flight (its fence is looked at next frame), the screen is not composed
 * yet, something waits to be sent, or a version is not yet shown or a fade runs. */
function wantsFrame(st: MapState): boolean {
  const tiles = st.land?.tiles, plan = st.plan;
  const toDraw = plan?.queue.some(w => !w.held && w.ready) ?? false;
  return st.job !== null || st.dirty || st.planDue || st.drawing !== null || toDraw || st.month.running() || st.versions.pending !== null || st.versions.fading() || detailWaiting() || st.live.toSend()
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
  const v = viewOf(st), key = [v.x, v.y, v.w, v.h, v.s].join();
  if (key !== st.seen) { st.seen = key; st.onView(v); }
  if (wantsFrame(st) || moving(st) && st.gesture.size > 0) st.redraw();
  betweenSoon(st);
}
