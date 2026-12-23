// What moves in real time while the view stands still: the one timer of the layer's steps and the animations that beat over the plates
// (the water's light, the live layer); and the versions a month, a look or a change of places begin.
import { coastMode } from './coast-mode';
import { schedule } from './schedule';
import { between } from './between';
import { scene } from './scene-clock';
import { type MapState } from './map-state';
import { viewOf } from './map-camera';
import { dueNext, monthTurn } from './map-season';
import { screenOf, viewSharp } from './map-plan';
import { type Of, SEASON_FADE_MS } from './map-version';
import { marksIn } from './blow-book';
import type { Places } from './ground-catchup';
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

/** The time the card takes to draw plates for the whole screen at the measured rate, ms (0: no grid). */
export function screenMs(st: MapState): number {
  const g = st.grid;
  return g ? st.budget.screenMs(st.cv.clientWidth * st.cv.clientHeight * st.drawnDpr() ** 2) : 0;
}

/** Whether the world's frames of a season came that no version was begun for (the epoch has moved on from the one the last version was begun for): a version is due, and a frame is wanted to begin it. */
export function seasonDue(st: MapState): boolean { return st.epochFor !== between.epoch; }

/** Begin the version that is due (map-season.ts `dueNext`): the first; a look; what the player's hand did; the season that came (the months that came since the last began are one: its generations are the latest published);
 * what events swept (ground-catchup.ts). A look or a hand's change is drawn in place of the version being drawn. None begins while a month's frame is made in steps (month-stage.ts): it is published whole, then its version begins.
 * A month begins on its turn, and one drawn aside is let go where it is not its turn (map-season.ts `monthTurn`). The screen is sharp where every cell in view has a plate at the depth asked (`viewSharp`); to begin a month the focus is at rest too. */
export function refresh(st: MapState): void {
  const { versions, catchup } = st, now = performance.now(), waited = versions.waited(between.epoch, now);
  if (st.month.running()) return;
  const g = st.grid!, sharp = () => viewSharp(st, g, screenOf(st, g));
  // (A fade under way is not cut short of its own picture, but it does not keep the hand waiting.)
  if (catchup.handDue()) versions.hurry(now);
  if (versions.waitingMonth() && !monthTurn(sharp(), waited)) dropPending(st);
  const v = versions.current, due = seasonDue(st);
  const turn = v !== null && !versions.pending && due && monthTurn(!st.sharp.moving() && sharp(), waited);
  const next = dueNext({ current: v !== null, lookChanged: v !== null && v.look !== st.lookKey(), pending: versions.pending?.of ?? null, fading: versions.fading(),
    seasonDue: due, turn, hand: versions.shown !== null && catchup.handDue(), events: catchup.eventsWait(now, screenMs(st)) === 0 });
  if (next === 'season') beginVersion(st, next, null, SEASON_FADE_MS);
  else if (next === 'look') beginVersion(st, next, null, 0);
  else if (next === 'event') { const places = catchup.tick(now, screenMs(st))!; beginVersion(st, next, places, places.fadeMs); }
  else if (next === 'hand') {
    if (versions.pending) dropPending(st);
    const places = catchup.takeHand()!;
    beginVersion(st, next, places, places.fadeMs);
  }
  showShare(st);
}

/** Let the version drawn aside go, with its plates, trees' tiles and generations. What it took waits again; a season let go is due again, and begins anew, of the latest month published. */
function dropPending(st: MapState): void {
  const season = st.versions.pending!.of === 'season';
  st.versions.drop();
  st.catchup.giveBack();
  st.store.dropAside(); st.layer?.tiles.store.dropAside();
  if (season) st.epochFor = -1;
  releaseGenerations(st);
}

/** Begin a version (`of`: what for) in the look now, its fire at the scene time now, fading in over the one shown in `fadeMs`: of the whole map (`places` null), reading the latest generations published (a month's publish and the version that shows it
 * are one step: every plate of the version reads those generations) and the latest marks, or of `places`, reading the generations and marks of the version shown, with the rows and the marks of the changed squares taken from the latest (so the version keeps the
 * season shown and only the changed squares differ). Where those cannot be laid as one (the latest tables have another shape) it is of the whole map. The plates drawn aside before are let go. */
function beginVersion(st: MapState, of: Of, places: Places | null, fadeMs: number): void {
  const shown = st.versions.shown;
  const { gpu, layer, land: map } = st;
  const same = places !== null && shown !== null && (!places.rows.length || !gpu || ((!layer || layer.patchable(shown.cover)) && (!map || shown.land !== 0)));
  const patched = same && places.rows.length > 0;
  const cover = same ? (patched && gpu && layer ? layer.patch(gpu, shown.cover, places.rows) : shown.cover) : gpu && layer ? layer.adopt(gpu) : 0;
  const land = same ? (patched && gpu && map ? map.patch(gpu, shown.land, places.rows) : shown.land) : gpu && map ? map.adopt(gpu) : 0;
  const latest = st.blows?.list() ?? [], marks = same ? marksIn(shown.marks, latest, places.boxes, st.cellM) : latest;
  st.store.dropAside(); st.layer?.tiles.store.dropAside();
  st.versions.begin({ of, epoch: same ? shown.epoch : between.epoch, look: st.lookKey(), fireMs: scene.ms(), cover, land, fields: same ? shown.fields : st.mapOf, marks, boxes: same ? places.boxes : null, fadeMs, from: st.blows?.from(marks) ?? 0 });
  if (!same) { st.epochFor = between.epoch; st.catchup.whole(places); }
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
 * change of a place that waits (ground-catchup.ts) and the refresh that waits for the view to rest, whichever is sooner: the one timer of every timed layer, and of the animations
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
  const wait = Math.min(drawn, beat, st.beat.pace.resumeIn(now));
  if (wait === Infinity) return;
  st.soonTimer = schedule.after(wait, () => {
    st.ticks.run(performance.now());
    if (drawn <= wait + 1) st.invalidate(); else betweenSoon(st);
  });
}
