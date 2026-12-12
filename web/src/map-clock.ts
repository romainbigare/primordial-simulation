// What moves in real time while the view stands still: the one timer of the world's blend keyframes, the layer's steps and the
// animations that beat over the plates (the water's light, the live layer); and the versions the keyframes begin.
import { schedule } from './schedule';
import { between } from './between';
import { levelsAt } from './plate-grid';
import { type MapState } from './map-state';
import { viewOf } from './map-camera';
import { drawShare } from './map-version';

/** How often the live layer, drawn at every composed frame, is drawn again where nothing else asks for a frame, looking whether
 * a program it went without is made, ms. */
const MADE_POLL_MS = 50;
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
 * where the blend is done and no fade runs, the clock's own share. */
export function showShare(st: MapState): void {
  const v = st.versions.shown;
  between.show(!v || (v.share >= 1 && !between.running()) ? null : drawShare(v));
}

/** How many keyframes a blend has: as many as the card draws a screenful of plates in `KEY_BUDGET` of the time it takes (at most
 * `KEYS_MOST`), one where nothing was timed yet. */
export function keyCount(st: MapState): number {
  const g = st.grid;
  if (!g) return 1;
  const ms = st.budget.screenMs(levelsAt(g, st.cam.s * st.drawnDpr()).fine, st.cv.clientWidth * st.cv.clientHeight * st.drawnDpr() ** 2);
  return Math.min(KEYS_MOST, Math.max(1, Math.floor((KEY_BUDGET * between.length()) / Math.max(ms, 1))));
}

/** Begin the versions the clock asks for: one for a frame of the world that arrived (at once where the blend does not run: the
 * world's own edit, a tape's frame; else the first keyframe is the one that comes next), one for each keyframe of the blend that is
 * due, which comes in over the last in the time to the next (`Between.nextKey`), and one for a look the map is drawn in. The world's
 * time never begins a version while one is being drawn: it comes after that one is shown (`nextKey` takes the keyframe the clock is at then,
 * the ones passed are skipped), so a card slower than the world sharpens the picture at each version and never starves it; a look or an
 * edit, which the player asked for, is drawn at once in place of the one being drawn. */
export function keyframe(st: MapState): void {
  const frame = st.keysFor !== between.frames, running = between.running(), { versions } = st;
  if (frame) {
    st.keysFor = between.frames; st.keyShare = running ? 0 : 1;
    if (!running || !versions.current) versions.begin(between.frames, st.keyShare, st.lookKey(), 0);
  }
  between.setKeys(keyCount(st));
  const next = between.nextKey(st.keyShare);
  if (next && next.wait <= 0 && !versions.pending) {
    st.keyShare = next.share;
    versions.begin(between.frames, next.share, st.lookKey(), next.ms);
  } else if (versions.current && versions.current.look !== st.lookKey()) versions.begin(between.frames, versions.current.share, st.lookKey(), 0);
  showShare(st);
}

/** Draw the next keyframe of the world's blend when its time comes (between.ts `nextKey`), or the layer's next step where it
 * moves in real time (`GpuLayer.moving`: a gait), whichever is sooner: the one timer of every timed layer, and of the animations
 * that beat over the plates (`ticks`). The page is seen. */
export function betweenSoon(st: MapState): void {
  schedule.cancel(st.keyTimer);
  if (document.hidden) return;
  const now = performance.now();
  const next = st.keysFor === between.frames && !st.versions.pending ? between.nextKey(st.keyShare) : null;
  const step = st.layer?.moving?.() ?? null;
  const drawn = Math.min(next ? next.wait + 1 : Infinity, step === null ? Infinity : step - (now % step) + 1);
  const wait = Math.min(drawn, st.ticks.wait(now));
  if (wait === Infinity) return;
  st.keyTimer = schedule.after(wait, () => {
    st.ticks.run(performance.now());
    if (drawn <= wait + 1) st.invalidate(); else betweenSoon(st);
  });
}

/** The period, ms, the live layer moves at (`LiveLayer.moving`). */
const liveStep = (st: MapState): number | null => st.live.moving();

/** Whether the live layer (animals, flames: live-pass.ts) is drawn again at its own pace: some layer of it moves in view
 * (`LivePass.moving`) and the page is seen; or it went without a program that is not made yet (it is looked at every
 * `MADE_POLL_MS`). */
export function liveWanted(st: MapState): boolean {
  return !document.hidden && (st.liveWaiting || liveStep(st) !== null);
}

/** How often the live layer is drawn again, times a second (`liveWanted`). */
export function liveFps(st: MapState): number { return 1000 / (st.liveWaiting ? MADE_POLL_MS : liveStep(st) ?? MADE_POLL_MS); }
