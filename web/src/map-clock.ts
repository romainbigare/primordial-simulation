// What moves in real time while the view stands still: the one timer of the layer's steps and the animations that beat over the plates
// (the water's light, the live layer); and the versions a month, a look or a catch-up of the ground begin.
import { schedule } from './schedule';
import { between } from './between';
import { scene } from './scene-clock';
import { type MapState } from './map-state';
import { MOVE_REST_MS, moving, viewOf } from './map-camera';
import type { Squares } from './plate-grid';
import { viewHeld } from './plate-choice';
import { screenOf } from './map-plan';

/** Whether the water moves in real time: the page is seen, the map shows the earth, moving water shows in view (land.ts
 * `watered`), the clock is not held (a picture of the tool, `between.hold`) and the card keeps up (pace.ts `WaterPace`). Then
 * the plates in view that hold moving water are lit at the real time now (`beat`), while the world plays as while it stands
 * still: the water moves as the live layer does, never by plates that fade in over each other. */
export function waterLive(st: MapState): boolean {
  const v = viewOf(st), land = st.land;
  return !document.hidden && !!land && st.look.mode === 'earth' && !st.beat.pace.stopped(performance.now()) && !between.isHeld()
    && land.watered(v.x, v.y, v.w, v.h, st.cellM / (v.s * st.drawnDpr()));
}

/** What the version shown tells the layers that read it: the time its fire stands at, told to the fire (the flames' veil over what the front crossed
 * since), and the generation of the month it reads, told to the live map (the live layers read it). */
export function showShare(st: MapState): void {
  const v = st.versions.shown;
  if (st.fire) st.fire.grounded = v?.fireMs ?? null;
  st.land?.show(v?.land ?? 0);
}

/** The time the card takes to draw plates for the whole screen, ms (0: none timed). */
export function screenMs(st: MapState): number {
  const g = st.grid;
  return g ? st.budget.screenMs(st.cv.clientWidth * st.cv.clientHeight * st.drawnDpr() ** 2) : 0;
}

/** Begin the version a refresh is due for: the first, at once; then one for a world's frame that arrived (the months that came since the last began are one: its generations are the latest published),
 * for a look, and for the squares an event swept (ground-catchup.ts), each only where the view rests and no refresh is being drawn, so a card slower than the world
 * refreshes the plates at each version it can and never starves them. A look the player asked for is drawn at once in place of the one being drawn. None begins while a month's frame is made in steps
 * (month-stage.ts): it is published whole, then its version begins. */
export function refresh(st: MapState): void {
  if (st.month.running()) return;
  const { versions } = st, v = versions.current;
  if (!v) beginVersion(st, null);
  else if (v.look !== st.lookKey()) beginVersion(st, null);
  else if (refreshFree(st)) {
    if (st.framesFor !== between.frames) beginVersion(st, null);
    else {
      const swept = st.catchup.tick(performance.now(), screenMs(st));
      if (swept) beginVersion(st, swept);
    }
  }
  showShare(st);
}

/** Whether a refresh may begin: the view rests, none is being drawn, and every plate of the view is held (a month never takes the turn of the plates the view lacks: they are drawn first, in place). */
function refreshFree(st: MapState): boolean {
  const g = st.grid;
  return g !== null && !moving(st) && !st.versions.pending && viewHeld(g, screenOf(st, g), p => st.store.best(p) !== null);
}

/** Whether a refresh is due and waits for the view to rest. */
export function refreshWaits(st: MapState): boolean {
  return st.grid !== null && !st.versions.pending && (st.framesFor !== between.frames || st.catchup.wait(performance.now(), screenMs(st)) !== Infinity);
}

/** Begin a version of the world's frames now in the look now, its fire at the scene time now, over `box` (null: all of the map) and its cover and land the latest generations published (a month's publish and the version that shows it are one step: every plate of the version reads those generations): the plates drawn aside before are let go. */
function beginVersion(st: MapState, box: Squares | null): void {
  const cover = st.gpu && st.layer ? st.layer.adopt(st.gpu) : 0, land = st.gpu && st.land ? st.land.adopt(st.gpu) : 0;
  st.store.dropAside();
  st.versions.begin(between.frames, st.lookKey(), scene.ms(), cover, land, box);
  st.framesFor = between.frames;
  if (!box) st.catchup.clear();
  releaseGenerations(st);
}

/** Give up the generations of the cover and of the live map's month that no version able to draw plates reads (the shown and the pending): at most two of each are on the card. */
export function releaseGenerations(st: MapState): void {
  if (!st.gpu) return;
  st.layer?.release(st.gpu, st.versions.held('cover'));
  st.land?.release(st.gpu, st.versions.held('land'));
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
  const rests = refreshWaits(st) && moving(st) ? st.movedAt + MOVE_REST_MS - now : Infinity;
  const drawn = Math.min(caught === Infinity ? Infinity : caught + 1, rests === Infinity ? Infinity : rests + 1, step === null ? Infinity : step - (now % step) + 1, st.live.dueIn(now) + 1);
  const wait = Math.min(drawn, st.ticks.wait(now));
  if (wait === Infinity) return;
  st.soonTimer = schedule.after(wait, () => {
    st.ticks.run(performance.now());
    if (drawn <= wait + 1) st.invalidate(); else betweenSoon(st);
  });
}
