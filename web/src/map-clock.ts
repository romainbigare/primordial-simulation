// What moves in real time while the view stands still: the one timer of the world's blend keyframes, the layer's steps and the
// animations that beat over the plates (the water's light, the live layer); and the versions the keyframes begin.
import { schedule } from './schedule';
import { FADE_LEAST_MS, between } from './between';
import { scene } from './scene-clock';
import { levelsAt } from './plate-grid';
import { type MapState } from './map-state';
import { viewOf } from './map-camera';
import { drawShare } from './map-version';

/** While the world's frames blend (between.ts) the map is drawn by the numbers at up to `KEYS_MOST` keyframes of the blend, as
 * many as take the card no more than `KEY_BUDGET` of the blend's time to draw a screenful of plates (`keyCount`); a keyframe
 * comes in over the last by one fade over the time to the next. */
const KEYS_MOST = 6, KEY_BUDGET = 0.25;

/** Whether the water moves in real time: the page is seen, the map shows the earth, moving water shows in view (land.ts
 * `watered`), the clock is not held (a picture of the tool, `between.hold`) and the card keeps up (pace.ts `WaterPace`). Then
 * the plates in view that hold moving water are lit at the real time now (`beat`), while the world plays as while it stands
 * still: the water moves as the live layer does, never by plates that fade in over each other. */
export function waterLive(st: MapState): boolean {
  const v = viewOf(st), land = st.land;
  return !document.hidden && !!land && st.look.mode === 'earth' && !st.beat.pace.stopped(performance.now()) && !between.isHeld()
    && land.watered(v.x, v.y, v.w, v.h, st.cellM / (v.s * st.drawnDpr()));
}

/** The share the plates of the version shown are drawn at, told to the clock for the layers that read it (`between.show`): null
 * where the blend is done and no fade runs, the clock's own share; and the time its fire stands at, told to the fire (the flames' veil over
 * what the front crossed since) and the generation of the month it reads, told to the live map (the live layers read it). */
export function showShare(st: MapState): void {
  const v = st.versions.shown;
  if (st.fire) st.fire.grounded = v?.fireMs ?? null;
  st.land?.show(v?.land ?? 0);
  between.show(!v || (v.share >= 1 && !between.running()) ? null : drawShare(v));
}

/** The time the card takes to draw plates for the whole screen, ms (0: none timed). */
export function screenMs(st: MapState): number {
  const g = st.grid;
  return g ? st.budget.screenMs(levelsAt(g, st.cam.s * st.drawnDpr()).fine, st.cv.clientWidth * st.cv.clientHeight * st.drawnDpr() ** 2) : 0;
}

/** How many keyframes a blend has: as many as the card draws a screenful of plates in `KEY_BUDGET` of the time it takes (at most
 * `KEYS_MOST`), one where nothing was timed yet. */
export function keyCount(st: MapState): number {
  if (!st.grid) return 1;
  const ms = screenMs(st);
  return Math.min(KEYS_MOST, Math.max(1, Math.floor((KEY_BUDGET * between.length()) / Math.max(ms, 1))));
}

/** Begin the versions the clock asks for: one for a frame of the world that arrived (at once where the blend does not run: the
 * world's own edit, a tape's frame; else the first keyframe is the one that comes next), one for each keyframe of the blend that is
 * due, which comes in over the last in the time to the next (`Between.nextKey`), and one for a look the map is drawn in. The world's
 * time never begins a version while one is being drawn: it comes after that one is shown (`nextKey` takes the keyframe the clock is at then,
 * the ones passed are skipped), so a card slower than the world sharpens the picture at each version and never starves it; a look or an
 * edit, which the player asked for, is drawn at once in place of the one being drawn. None begins while a month's frame is made in steps (month-stage.ts): it is published whole, then its version begins. */
export function keyframe(st: MapState): void {
  if (st.month.running()) return;
  const frame = st.keysFor !== between.frames, running = between.running(), { versions } = st;
  if (frame) {
    st.keysFor = between.frames; st.keyShare = running ? 0 : 1;
    if (!running || !versions.current) beginVersion(st, st.keyShare, 0);
  }
  between.setKeys(keyCount(st));
  const next = between.nextKey(st.keyShare);
  if (next && next.wait <= 0 && !versions.pending) {
    st.keyShare = next.share;
    beginVersion(st, next.share, next.ms);
  } else if (versions.current && versions.current.look !== st.lookKey()) beginVersion(st, versions.current.share, 0);
  catchUp(st);
  showShare(st);
}

/** Begin the version of a catch-up of the ground (ground-catchup.ts) where squares were swept and none is being drawn: the same frames, share and look, its
 * fire at the scene time now; the plates outside the swept squares are carried over, and it comes in over the last by a short fade, as a world change does. */
function catchUp(st: MapState): void {
  const { versions } = st, v = versions.current;
  if (!v || versions.pending || !st.grid) return;
  const swept = st.catchup.tick(performance.now(), screenMs(st));
  if (!swept) return;
  const next = versions.begin(v.frames, v.share, v.look, FADE_LEAST_MS, scene.ms(), v.cover, v.land);
  st.store.carry(st.grid, swept, v.id, next.id);
}

/** Begin a version of the world's frames at `share` in the look now, its fire at the scene time now and its cover the latest generation published (a month's publish and the version that shows it are one step: every plate of the version reads that generation), coming in over the last in `fadeMs`: it draws every plate, so squares swept before it are drawn by it. */
function beginVersion(st: MapState, share: number, fadeMs: number): void {
  const cover = st.gpu && st.layer ? st.layer.adopt(st.gpu) : 0, land = st.gpu && st.land ? st.land.adopt(st.gpu) : 0;
  st.versions.begin(between.frames, share, st.lookKey(), fadeMs, scene.ms(), cover, land);
  releaseGenerations(st);
  st.catchup.clear();
}

/** Give up the generations of the cover and of the live map's month that no version able to draw plates reads (the shown and the pending): at most two of each are on the card. */
export function releaseGenerations(st: MapState): void {
  if (!st.gpu) return;
  st.layer?.release(st.gpu, st.versions.held('cover'));
  st.land?.release(st.gpu, st.versions.held('land'));
}

/** Draw the next keyframe of the world's blend when its time comes (between.ts `nextKey`), the layer's next step where it
 * moves in real time (`GpuLayer.moving`), or the live layer's next change (`LivePass.dueIn`), whichever is sooner: the one timer of every timed layer, and of the animations
 * that beat over the plates (`ticks`). The page is seen. */
export function betweenSoon(st: MapState): void {
  schedule.cancel(st.keyTimer);
  if (document.hidden) return;
  const now = performance.now();
  const next = st.keysFor === between.frames && !st.versions.pending ? between.nextKey(st.keyShare) : null;
  const step = st.layer?.moving?.() ?? null;
  const caught = st.versions.pending ? Infinity : st.catchup.wait(now, screenMs(st));
  const drawn = Math.min(next ? next.wait + 1 : Infinity, caught === Infinity ? Infinity : caught + 1, step === null ? Infinity : step - (now % step) + 1, st.live.dueIn(now) + 1);
  const wait = Math.min(drawn, st.ticks.wait(now));
  if (wait === Infinity) return;
  st.keyTimer = schedule.after(wait, () => {
    st.ticks.run(performance.now());
    if (drawn <= wait + 1) st.invalidate(); else betweenSoon(st);
  });
}
