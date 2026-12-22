// What moves in real time while the view stands still: the one timer of the layer's steps and the animations that beat over the plates
// (the water's light, the live layer); and the versions a month, a look or a catch-up of the ground begin.
import { coastMode } from './coast-mode';
import { schedule } from './schedule';
import { between } from './between';
import { scene } from './scene-clock';
import { type MapState } from './map-state';
import { viewOf } from './map-camera';
import { dueNext } from './map-season';
import { screenOf, viewSharp } from './map-plan';
import { BOX_FADE_MS, SEASON_FADE_MS } from './map-version';
import type { Squares } from './plate-grid';
import { airPhase, airUntilWeather } from './atmosphere';

/** The atmosphere is animated only where its square field is visible on the Earth view. */
export function airLive(st: MapState): boolean {
  if (document.hidden || st.reducedMotion || between.isHeld() || !st.land || st.look.mode !== 'earth' || st.beat.pace.stopped(performance.now())) return false;
  const v = viewOf(st), mpp = airMpp(st);
  const x = st.globe ? -st.cam.ox / st.cam.s : v.x, w = st.globe ? st.cv.clientWidth / st.cam.s : v.w;
  return mpp <= AIR_FAR_M_PX && st.season.airVisible(x, v.y, w, v.h, st.globe !== null, mpp < AIR_PLANTS_M_PX, mpp < AIR_PLANTS_M_PX && st.land.hasDunesIn(x, v.y, w, v.h, st.globe !== null), mpp < AIR_PLANTS_M_PX);
}
/** Past this scale the moving banks are smaller than the view can usefully resolve. */
const AIR_FAR_M_PX = 120;
/** Near views sample the slow atmospheric drift a little more often. */
export function airFps(st: MapState): number {
  return Math.min(airMpp(st) < AIR_CLOSE_M_PX ? 12 : 6, st.beat.pace.fps());
}
/** The screen pixel's span on the ground, m. */
function airMpp(st: MapState): number { return st.cellM / (st.cam.s * st.drawnDpr()); }
const AIR_CLOSE_M_PX = 1;
/** Gusts show only closer than this, m/px; wider clear views can wait for the next weather bank. */
const AIR_PLANTS_M_PX = 3;
/** Wide clear views draw their last clear frame, then defer until a weather bank can return. */
export function airDefer(st: MapState, now: number, last: number | undefined): number {
  if (airMpp(st) < AIR_PLANTS_M_PX || airPhase(now) >= 0 || (last !== undefined && airPhase(last) >= 0)) return 0;
  return 1000 * airUntilWeather(now);
}

/** Whether the water moves in real time: the page is seen, the map shows the earth, moving water shows in view (land.ts
 * `watered`), the clock is not held (a picture of the tool, `between.hold`) and the card keeps up (pace.ts `WaterPace`). Then
 * the screen samples one clock for every plate in view, while the world plays as while it stands
 * still: the water moves as the live layer does, never by plates that fade in over each other. */
export function waterLive(st: MapState): boolean {
  if (coastMode === 'quiet') return false;
  const v = viewOf(st), land = st.land;
  return !document.hidden && st.beat.visible.size > 0 && !!land && st.look.mode === 'earth' && !st.beat.pace.stopped(performance.now()) && !between.isHeld()
    && land.watered(v.x, v.y, v.w, v.h, st.cellM / (v.s * st.drawnDpr()));
}

/** What the version the screen reads (`Versions.seen`: the one shown, and while a fade runs the one with the larger share) tells the layers that read it: the time its fire stands at, told to the fire (the
 * flames' veil over what the front crossed since), and the generation of the month it reads, told to the live map (the live layers read its end state). */
export function showShare(st: MapState): void {
  const v = st.versions.seen(performance.now());
  if (st.fire) st.fire.grounded = v?.fireMs ?? null;
  st.land?.show(v?.land ?? 0);
}

/** The time the card takes to draw plates for the whole screen, ms (0: none timed). */
export function screenMs(st: MapState): number {
  const g = st.grid;
  return g ? st.budget.screenMs(st.cv.clientWidth * st.cv.clientHeight * st.drawnDpr() ** 2) : 0;
}

/** Whether the world's frames of a season came that no version was begun for (the epoch has moved on from the one the last version was begun for): a version is due, and a frame is wanted to begin it. */
export function seasonDue(st: MapState): boolean { return st.epochFor !== between.epoch; }

/** Begin the version that is due (map-season.ts `dueNext`): the first, at once; a look; then, where none is pending, the world's frame that arrived (the months that came since the last began are one: its generations are the latest published),
 * and the squares an event swept (ground-catchup.ts). A look the player asked for is drawn at once in place of the one being drawn. None begins while a month's frame is made in steps (month-stage.ts): it is published whole, then its version begins.
 * What the player looks at comes first: a month begins only while the screen is sharp (every cell in view has a plate at the depth asked, `viewSharp`, and the focus is at rest), and one drawn aside is let go when a cell in view has none. */
export function refresh(st: MapState): void {
  if (st.month.running()) return;
  const { versions } = st, g = st.grid!;
  if (versions.waitingMonth() && !viewSharp(st, g, screenOf(st, g))) letGoMonth(st);
  const v = versions.current, due = seasonDue(st);
  const sharp = v !== null && !versions.pending && due && !st.sharp.moving() && viewSharp(st, g, screenOf(st, g));
  const swept = v && !versions.pending && !sharp ? st.catchup.tick(performance.now(), screenMs(st)) : null;
  const next = dueNext({ current: v !== null, lookChanged: v !== null && v.look !== st.lookKey(), pending: versions.pending !== null, seasonDue: due, sharp, swept: swept !== null });
  if (next === 'season') beginVersion(st, null, SEASON_FADE_MS);
  else if (next === 'look') beginVersion(st, null, 0);
  else if (next === 'box') beginVersion(st, swept, BOX_FADE_MS);
  showShare(st);
}

/** Let the month drawn aside go, with its plates, trees' tiles and generations: it is due again, and begins anew, of the latest month published. */
function letGoMonth(st: MapState): void {
  st.versions.drop();
  st.store.dropAside(); st.layer?.tiles.store.dropAside();
  st.epochFor = -1;
  releaseGenerations(st);
}

/** Begin a version of the world's frames now in the look now, its fire at the scene time now, over `box` (null: all of the map), fading in over the one shown in `fadeMs`. A month and a look read the latest generations published (a month's publish and the version that shows it are one step: every plate of the version reads those generations); a catch-up reads those of the version shown (it is
 * of the same month): the plates drawn aside before are let go. */
function beginVersion(st: MapState, box: Squares | null, fadeMs: number): void {
  const shown = st.versions.shown, same = box !== null && shown !== null;
  const cover = same ? shown.cover : st.gpu && st.layer ? st.layer.adopt(st.gpu) : 0, land = same ? shown.land : st.gpu && st.land ? st.land.adopt(st.gpu) : 0;
  st.store.dropAside(); st.layer?.tiles.store.dropAside();
  st.versions.begin(same ? shown.epoch : between.epoch, st.lookKey(), scene.ms(), cover, land, same ? shown.fields : st.mapOf, box, fadeMs);
  if (!same) st.epochFor = between.epoch;
  if (!box) st.catchup.clear();
  releaseGenerations(st);
}

/** Give up the generations of the cover and of the live map's month, and the map's squares, that no version able to draw plates reads (the shown and the pending): at most two of each are on the card. */
export function releaseGenerations(st: MapState): void {
  if (!st.gpu) return;
  st.layer?.release(st.gpu, st.versions.held('cover'));
  st.season.release(st.gpu, st.versions.held('cover'));
  st.land?.release(st.gpu, st.versions.held('land'));
  st.releaseSquares([...st.versions.held('fields'), st.mapOf]);
}

/** Draw what is due in real time: the layer's next step where it moves in real time (`GpuLayer.moving`), the live layer's next change (`LivePass.dueIn`), the
 * catch-up of the ground (ground-catchup.ts) and the refresh that waits for the view to rest, whichever is sooner: the one timer of every timed layer, and of the animations
 * that beat over the plates (`ticks`). The page is seen. */
export function betweenSoon(st: MapState): void {
  schedule.cancel(st.soonTimer);
  if (document.hidden) return;
  const now = performance.now();
  const step = st.layer?.moving?.() ?? null;
  const caught = st.versions.pending ? Infinity : st.catchup.wait(now, screenMs(st));
  const drawn = Math.min(caught === Infinity ? Infinity : caught + 1, step === null ? Infinity : step - (now % step) + 1, st.live.dueIn(now) + 1);
  // A continuous draw runs before timers on the shared schedule. Consume a due beat here so
  // cancelling and rearming the timer cannot starve water and live animation during terrain work.
  const beat = st.ticks.wait(now);
  if (beat === 0) { st.ticks.run(now); return; }
  const speculation = st.budget.speculationWait(now);
  const wait = Math.min(drawn, beat, st.beat.pace.resumeIn(now), speculation);
  if (wait === Infinity) return;
  st.soonTimer = schedule.after(wait, () => {
    st.ticks.run(performance.now());
    if (speculation <= wait + 1) { st.budget.speculationWake(); st.planDue = true; st.scheduleFrame(); }
    if (drawn <= wait + 1) st.invalidate(); else betweenSoon(st);
  });
}
