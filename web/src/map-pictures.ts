// The pictures the map was drawn into: the textures in turn, which are shown and which may be drawn into, and the fade by
// which a new picture comes in over what the screen showed.
import { Format, Gpu, HeldGpu, Texture } from './gpu';
import { schedule } from './schedule';
import { compose } from './map-compose';
import { FADE_MS } from './map-state';
import type { MapState } from './map-state';
import type { Pic } from './map-types';

/** The format of the textures the map is drawn into below the screen's pixels and for its sharp picture. */
const MAP_TARGET: Format = 'rgba8unorm';

/** Drop picture texture `t` on `gpu`, and forget it as a picture shown. */
function dropPicture(st: MapState, gpu: Gpu, t: Texture): void {
  if (st.last?.t === t) st.last = null;
  st.beat.forget(gpu, t);
  if (st.fade?.from.some(p => p.t === t)) st.fade = null;
  if (st.fadeFrom?.some(p => p.t === t)) st.fadeFrom = null;
  st.live.forget(gpu, t);
  gpu.drop(t);
}

/** Texture `t` is about to be drawn into: a fade that reads it ends, the last picture shown whole, and what the
 * next picture was to come in over holds it no more (a fade never shows what is drawn into it meanwhile). */
export function drawingInto(st: MapState, gpu: HeldGpu, t: Texture): void {
  if (st.fadeFrom?.some(p => p.t === t)) st.fadeFrom = st.fadeFrom.filter(p => p.t !== t);
  if (st.fadeFrom?.length === 0) st.fadeFrom = null;
  if (!st.fade?.from.some(p => p.t === t)) return;
  st.fade = null;
  present(st, gpu, null);
}

/** Stop the pictures drawn over frames: the sharp picture (and the rest before it) and those about the view. */
export function stopPictures(st: MapState): void {
  schedule.cancel(st.sharpTimer);
  schedule.cancel(st.aroundTimer);
  st.aroundRun++;
  st.aroundFor = '';
  st.resting = false;
  st.sharpening = null;
}

/** Show on the screen pictures `pics` (those of this look, in order, each over the last) where the camera puts the
 * squares they hold now, over the map's background; the sharp picture being drawn of the view before is stopped. A
 * picture drawn anew as the view moves that is still coming in (`present`) goes on coming in over what it came in
 * over, moved alike, at the next frames. */
export function showMoved(st: MapState, gpu: HeldGpu, pics: (Pic | null)[]): void {
  stopPictures(st);
  schedule.cancel(st.fadeFrame);
  const look = st.lookKey(), f = st.fade, a = faded(st);
  st.fadeFrom = pics.filter((p): p is Pic => p?.look === look);
  if (f && a < 1 && st.last?.look === look) {
    compose(st, gpu, [...f.from.filter(p => p.look === look), st.last], a);
    st.redraw();
  } else {
    st.fade = null;
    compose(st, gpu, st.fadeFrom, 1);
  }
  gpu.submit();
}

/** Show the last picture drawn: where `from` is given (what the screen showed before it), it comes in over that in
 * the time `nextFade` asks (`FADE_MS` but for a keyframe of the world's blend), a frame at a time; a fade under way goes on from
 * what it came in over. */
export function present(st: MapState, gpu: HeldGpu, from: Pic[] | null): void {
  if (from?.length && !st.fade) st.fade = { from, at: performance.now(), ...st.nextFade };
  st.nextFade = { ms: FADE_MS, even: false };
  schedule.cancel(st.fadeFrame);
  const paint = () => {
    const look = st.lookKey(), last = st.last;
    if (!last || last.look !== look) return;
    const f = st.fade, a = faded(st);
    if (a >= 1) st.fade = null;
    compose(st, gpu, f && a < 1 ? [...f.from.filter(p => p.look === look), last] : [last], a);
    if (st.fade) st.fadeFrame = schedule.next(() => { paint(); gpu.submit(); });
    else trimSides(st, gpu);
  };
  paint();
}

/** How far the fade under way has come now, as the share the picture shown covers what it comes in over: eased in
 * and out, or at an even pace (`nextFade`); 1 where none is under way. */
function faded(st: MapState): number {
  const f = st.fade, a = f ? Math.min(1, (performance.now() - f.at) / f.ms) : 1;
  return f?.even ? a : a * a * (3 - 2 * a);
}

/** Texture `t`, or a new one where it is not `w` x `h`, for a picture, with its mip levels (a picture shown smaller
 * than it was drawn reads them, `compose`); `label` names it in the cost line (the view's pictures, or those about
 * it). */
export function sized(st: MapState, gpu: Gpu, t: Texture | null, w: number, h: number, label = 'picture'): Texture {
  if (t?.w === w && t.h === h) return t;
  if (t) dropPicture(st, gpu, t);
  return gpu.texture(label, w, h, MAP_TARGET, 1, Math.floor(Math.log2(Math.max(w, h))) + 1, true);
}

/** Whether picture texture `t` is the last shown or what a fade comes in over (so it is read, not drawn into). */
function isShown(st: MapState, t: Texture | null): boolean {
  return t !== null && (st.last?.t === t || !!st.fade?.from.some(p => p.t === t) || !!st.fadeFrom?.some(p => p.t === t));
}

/** Let go of the moving water's textures and the trees' depth of the pictures in turn that nothing shows, comes in over
 * or draws into: the beat and the live layer read them of the pictures shown alone, so the card holds them for those
 * (they are made anew when a picture is drawn into again). */
function trimSides(st: MapState, gpu: Gpu): void {
  for (const t of [...st.pictures, ...st.sharps]) {
    if (!t || isShown(st, t) || st.sharpening?.into === t) continue;
    st.beat.forget(gpu, t);
    st.live.forget(gpu, t);
  }
}

/** Of the textures `pool` taken in turns, one that neither the picture shown nor what it comes in over holds, made
 * `w` x `h`: drawing into it cuts no fade short. */
export function spare(st: MapState, gpu: HeldGpu, pool: (Texture | null)[], w: number, h: number): Texture {
  const i = Math.max(0, pool.findIndex(t => !isShown(st, t)));
  pool[i] = sized(st, gpu, pool[i], w, h);
  drawingInto(st, gpu, pool[i]!);
  return pool[i]!;
}
