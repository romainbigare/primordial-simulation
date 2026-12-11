// What moves in real time while the view stands still: the one timer of the world's blend keyframes, the layer's steps and
// the animations that beat over the picture (the water's light, the live layer), and the wait for programs not made yet.
import { schedule } from './schedule';
import { between } from './between';
import type { Gpu } from './gpu';
import { MOVE_REST_MS, keyCount } from './map-policy';
import type { MapState } from './map-state';
import { faded } from './map-pictures';
import { viewOf } from './map-camera';

/** How often a frame drawn without a program not made yet looks whether it is made, ms (`drawWhenMade`). */
const MADE_POLL_MS = 50;

/** Draw the map anew once the programs `waiting` that the frame just drawn went without are made (looked at every
 * `MADE_POLL_MS`); till then it stays due. So no frame waits for a program to be made: it draws without it. */
export function drawWhenMade(st: MapState, gpu: Gpu, waiting: string[]): void {
  schedule.cancel(st.madeTimer);
  st.wentWithout = waiting.length > 0;
  if (!waiting.length) return;
  st.gpuDue = true;
  const look = () => {
    if (waiting.every(name => gpu.ready(name))) st.redraw();
    else st.madeTimer = schedule.after(MADE_POLL_MS, look);
  };
  st.madeTimer = schedule.after(MADE_POLL_MS, look);
}

/** Whether the water moves in real time: the page is seen, the map shows the earth, moving water shows in view (land.ts
 * `watered`), the clock is not held (a picture of the tool, `between.hold`) and the card keeps up (pace.ts
 * `WaterPace`). Then each picture shown is lit at the real time now (`lit`), while the world plays as while it stands
 * still: the water moves as the live layer does, never by the pictures that fade in over each other. */
export function waterLive(st: MapState): boolean {
  const v = viewOf(st), land = st.land;
  return !document.hidden && !!land && st.look.mode === 'earth' && !st.beat.pace.stopped(performance.now()) && !between.isHeld()
    && land.watered(v.x, v.y, v.w, v.h, st.cellM / (v.s * st.drawnDpr()));
}

/** Whether the water's own beat draws the screen anew (`beatNow`): the water moves (`waterLive`), the last picture drawn
 * holds moving water, the view rests and no picture comes in over another (each frame of a fade lights its pictures). */
export function waterWanted(st: MapState): boolean {
  const last = st.last;
  return !!last?.motion && last.look === st.lookKey() && performance.now() - st.movedAt >= MOVE_REST_MS && !st.fade && waterLive(st);
}

/** The keyframe of the world's blend (between.ts) the map shows from now on: the next where it is due, and the picture
 * that follows comes in over the last by an even fade till the clock reaches its share (`fadeMs`). A new frame of the
 * world starts the blend at share 0 (what the screen shows) or, where it is shown at once, at 1. The number of keyframes
 * a blend has (`keyCount`) is set here from what a whole draw costs. Only the world's change fades: where no keyframe
 * is due and a fade runs, the picture drawn (for an asset that came, or a sharper picture) is drawn at the share the
 * screen shows now, so it shows whole at once (`present`) and the next keyframe fades from it. */
export function keyframe(st: MapState): void {
  const frame = st.keysFor !== between.frames;
  if (frame) { st.keysFor = between.frames; st.keyShare = between.running() ? 0 : 1; }
  between.setKeys(keyCount(st));
  const next = between.nextKey(st.keyShare), running = !frame && st.fade !== null && faded(st) < 1;
  let shown = st.keyShare;
  if (frame) st.owed = null;
  if (next && next.wait <= 0) {
    // (A key due while a fade runs goes on from it: the share on screen is `keyFrom` to `keyShare` by the fade's own run.)
    if (!st.fade) st.keyFrom = st.keyDrawn;
    st.keyShare = shown = next.share; st.fadeMs = next.ms; st.fadeNext(); st.owed = null;
  } else if (st.owed !== null && !running) {
    // The key an asset's picture cut short is drawn again, with the asset, and fades in over the time that was left.
    st.keyFrom = st.keyDrawn; st.fadeMs = st.owed; st.owed = null; st.fadeNext();
  } else if (running) {
    shown = st.keyFrom + (st.keyShare - st.keyFrom) * faded(st);
    st.owed ??= Math.max(st.fade!.ms * (1 - faded(st)), 1);
    st.invalidate();
  }
  st.keyDrawn = shown;
  between.show(shown >= 1 && !between.running() ? null : shown);
}

/** Draw the next keyframe of the world's blend when its time comes (between.ts `nextKey`), or the layer's next step
 * where it moves in real time (`GpuLayer.moving`: a gait), whichever is sooner: the one timer of every timed layer, and of the
 * animations that beat over the picture drawn (`ticks`). The page is seen and, for the layer's moves, the map is drawn
 * at the screen's own pixels. */
export function betweenSoon(st: MapState): void {
  schedule.cancel(st.keyTimer);
  if (document.hidden) return;
  const now = performance.now();
  const next = st.keysFor === between.frames ? between.nextKey(st.keyShare) : null;
  const step = st.pace.share < 1 ? null : st.layer?.moving?.() ?? null;
  const drawn = Math.min(next ? next.wait + 1 : Infinity, step === null ? Infinity : step - (now % step) + 1);
  const wait = Math.min(drawn, st.ticks.wait(now));
  if (wait === Infinity) return;
  st.keyTimer = schedule.after(wait, () => {
    st.ticks.run(performance.now());
    if (drawn <= wait + 1) st.invalidate(); else betweenSoon(st);
  });
}

/** The period, ms, the live layer moves at: where the map is drawn at fewer pixels than the screen's only the layers that move there do, the
 * animals at the slowest step of their pace (`LiveLayer.slow`). */
const liveStep = (st: MapState): number | null => st.live.moving(st.pace.share < 1);

/** Whether the live layer (animals, flames: live-pass.ts) is drawn again at its own pace: some layer of it moves in view
 * (`LivePass.moving`) and the page is seen; or it went without a program
 * that is not made yet (it is looked at every `MADE_POLL_MS`). */
export function liveWanted(st: MapState): boolean {
  return !document.hidden && (st.liveWaiting || liveStep(st) !== null);
}

/** How often the live layer is drawn again, times a second (`liveWanted`). */
export function liveFps(st: MapState): number { return 1000 / (st.liveWaiting ? MADE_POLL_MS : liveStep(st) ?? MADE_POLL_MS); }
