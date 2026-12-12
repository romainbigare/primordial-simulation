// The sharp picture: once the view rests, the map drawn anew at the screen's own pixels in tiles, into a texture out of
// sight, shown once whole.
import { between } from './between';
import { detailRetain } from './detail';
import { drawMap, fireTime, motionOf, nextFrame, tilesOf } from './map-drawing';
import { drawingInto, present, spare } from './map-pictures';
import { aroundSoon } from './map-rings';
import { betweenSoon, drawWhenMade, keyframe } from './map-clock';
import { picOf } from './map-types';
import type { MapState } from './map-state';
import type { Sharpening } from './map-types';

/** Start drawing the map at the screen's own pixels, in tiles each of about `SHARPEN_MS` on the GPU, into a texture
 * out of sight, shown once whole: the screen never shows a picture sharp in part (a tile drawn sharp, then the
 * stretched picture again as the view moves, flickers), and a picture of one date all over. */
export function sharpenSoon(st: MapState, xs: number[], d: number): void {
  const gpu = st.gpu, W = st.gpuCv!.width, H = st.gpuCv!.height, tiles = tilesOf(st, W, H);
  if (!gpu) return;
  if (st.sharp?.w !== W || st.sharp.h !== H) st.sharpOf = '';
  // All the sharp picture's tiles show one moment: the flow's signs where they stood and the world's frames at the
  // keyframe it began at.
  keyframe(st);
  between.pin();
  // (The ground's detail it begins with stays on the GPU till it ends, though a larger set comes meanwhile.)
  detailRetain(true);
  const into = spare(st, gpu, st.sharps, W, H), motion = motionOf(st, gpu, into);
  // What the layer works out before its draws holds for the whole view, so it is worked out once for all the tiles
  // (a new frame stops them); a program it goes without is waited for as a whole frame's is (`drawWhenMade`).
  const { cam: { s, ox, oy } } = st, waiting: string[] = [];
  gpu.begin();
  st.layer?.prepare(gpu, ox, oy, s, d, d, st.cv.clientWidth, st.cv.clientHeight, fireTime(), waiting);
  drawWhenMade(st, gpu, waiting);
  const job = { tiles, xs, d, key: st.viewKey(xs), into, ms: 0, cam: { ...st.cam }, motion };
  st.sharpening = job;
  sharpen(st, job);
}

/** Draw the next tile of the sharp picture `job` once the GPU has finished the last, and show the picture once all
 * are; a new frame stops it. */
function sharpen(st: MapState, job: Sharpening): void {
  const gpu = st.gpu, tile = job.tiles.shift(), W = st.gpuCv!.width, H = st.gpuCv!.height;
  if (st.sharpening !== job || !gpu || !tile || job.into.w !== W || job.into.h !== H) return;
  drawingInto(st, gpu, job.into);
  const p = drawMap(st, gpu, { into: job.into, clip: tile, data: job.motion.data, copies: job.motion.copies }, job.xs, job.d, job.d, [W, H], []);
  p.end();
  if (st.layer) st.live.cover(gpu, st.layer, job.into, job.motion.data[0], tile);
  if (!job.tiles.length) {
    st.sharpening = null; st.sharpOf = job.key;
    detailRetain(false);
    st.sharp = job.into;
    // (Sharp over the softer picture of the view it replaces: whole at once, with no fade, but for the keyframe of the
    // world's blend it began at, which comes in over the picture before.)
    st.last = picOf(st.sharp, job.cam, job.d, st.lookKey(), job.motion);
    present(st, gpu, st.fadeFrom);
    st.fadeFrom = null;
    aroundSoon(st);
  }
  gpu.submit();
  // A frame that came due meanwhile is drawn now, over this picture.
  if (!job.tiles.length && st.gpuDue) st.redraw();
  if (!job.tiles.length) betweenSoon(st);
  // The time the whole picture took the GPU is that of a frame at the screen's pixels: the next one's tiles are
  // sized by it (`sharpenSoon`), as the frames drawn whole are timed (`time`).
  const t0 = performance.now(), last = !job.tiles.length;
  gpu.done().then(() => {
    job.ms += performance.now() - t0;
    if (last) st.pace.take(job.ms); else nextFrame(() => sharpen(st, job));
  });
}
