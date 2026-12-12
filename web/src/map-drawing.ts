// Drawing the map into a texture: the background, the live map or the map's squares, the layer over them; in tiles where the
// card is slow.
import { Gpu, HeldGpu, Pass, Target, Texture, Uniforms, notMade } from './gpu';
import { schedule } from './schedule';
import { between } from './between';
import { frameOf, openSea } from './field-window';
import { leastOf } from './land-laws';
import type { Camera } from './gesture';
import type { Motion } from './beat';
import type { MapState } from './map-state';
import type { Page } from './ground-types';
import type { Rect } from './map-types';
import { BIND } from './layout';

/** Each tile of a picture drawn in parts takes the GPU about `SHARPEN_MS` and is no less than `TILE_LEAST` px a side. */
const SHARPEN_MS = 50, TILE_LEAST = 64;

/** The moving water of the picture `t` the map is drawn into now, at the real time of the clock the draw is held to
 * (between.ts): its two textures, and the places of the copies of the map the draw fills in (`drawMap`). */
export function motionOf(st: MapState, gpu: Gpu, t: Texture): Motion {
  const m = between.now();
  return { data: st.beat.dataFor(gpu, t), copies: [], at: m.realS, share: m.share, wind: st.land?.windNow() ?? null };
}

/** The tiles (x, y, w, h px) a picture of `w` x `h` px at the screen's pixels is drawn in, each of about
 * `SHARPEN_MS` on the GPU (by the time a whole frame at the screen's pixels took) and no less than `TILE_LEAST` px a
 * side: so no draw holds the card long. */
export function tilesOf(st: MapState, w: number, h: number): number[][] {
  const side = Math.max(TILE_LEAST, Math.floor(Math.sqrt((SHARPEN_MS / Math.max(st.pace.fullMs, SHARPEN_MS)) * w * h))), tiles: number[][] = [];
  for (let y = 0; y < h; y += side) for (let x = 0; x < w; x += side) tiles.push([x, y, Math.min(side, w - x), Math.min(side, h - y)]);
  return tiles;
}

/** Draw the map and the layer over it into texture `t` with camera `cam`, `k` of its pixels a css pixel, its detail
 * (the ground's and the plants') chosen as on a screen of `seen` px a css pixel, inside `clip` (x, y, w, h px) where
 * given; false where a program it needs is not made yet (then it is drawn without it). The layer is decided for this
 * draw; the next frame decides it for the view again. */
export function drawInto(st: MapState, gpu: HeldGpu, t: Texture, cam: Camera, k: number, seen: number, clip?: number[]): boolean {
  const was = st.cam, drawn = st.land?.drawn, waiting: string[] = [];
  st.cam = { ...cam };
  gpu.begin();
  st.layer?.prepare(gpu, cam.ox, cam.oy, cam.s, k, seen, t.w / k, t.h / k, fireTime(), waiting, clip);
  const p = drawMap(st, gpu, { into: t, clear: [...openSea(), 1], clip }, [cam.ox], k, seen, [t.w, t.h], waiting);
  p.end();
  if (st.layer) st.live.cover(gpu, st.layer, t, null, clip, false);
  st.cam = was;
  if (st.land && drawn !== undefined) st.land.drawn = drawn;
  return !waiting.length;
}

/** Where a draw of the map goes (`drawMap`): the target (a texture, or a layer of an array), what it is first filled with, the part of it drawn (x, y, w, h px),
 * and (for a picture that holds moving water) the targets beside it that the live map writes its moving water to (lib/motion.wgsl), and the places of the copies of
 * the map it draws (beat.ts `Motion.copies`). */
export interface MapInto { into: Target; clear?: number[]; clip?: number[]; data?: Target[]; copies?: Motion['copies'] }

/** How a draw reads the map: the camera (css px a square, the map's corner), and the page of ground tiles the live map's ground is read from
 * (`GroundTiles.pageFor`; by default the page of the view), and the time the fire's marks on the ground stand at (`fireTime` by default). */
export interface Reading { cam: Camera; page?: Page; now?: number }

/** Draw into `target` (of `size` px, `k` px a css px, on a screen of `d` px a css px) the background, and the live
 * map or the map's squares (a copy at each of `xs`, css px, as `reading` says the camera lies; by default the map's); the live map only once its program is made (else it adds
 * it to `waiting`), its detail chosen by the metres a pixel of `d` takes (land-laws.ts `leastOf`). Where the target has
 * data targets the live map writes its moving water to them, in a pass of its own (a program that writes one target
 * is never drawn into several). Returns the pass that goes on drawing into the target. */
export function drawMap(st: MapState, gpu: Gpu, target: MapInto, xs: number[], k: number, d: number, size: number[], waiting: string[], reading: Reading = { cam: st.cam }): Pass {
  const { w, h, look } = st, { s, oy } = reading.cam, now = reading.now ?? fireTime();
  // Copies meet on whole pixels, so no thin line shows between them.
  const edge = (c: number) => Math.round((xs[0] + c * w * s) * k);
  if (st.land) st.land.drawn = d;
  const mpp = st.cellM / (s * k), seen = st.cellM / (s * d), under = st.layer?.under(gpu, s, d);
  const missing = st.land ? notMade(gpu, ['land']) : [], made = st.land !== null && !missing.length, least = leastOf(seen);
  waiting.push(...missing);
  // Each copy is drawn over the part of the target it covers, so what a pixel reads of its place (`frameOf`) never
  // runs over more than the target's pixels.
  const frames = xs.map((_, c) => frameOf(edge(c), oy * k, mpp, seen));
  const lands = frames.map(f => st.land?.binds(gpu, look, f, reading.page));
  const live = lands[0] && under;
  const { into, clear, clip: part, data } = target;
  if (data) gpu.pass(data, [0, 0, 0, 0], part).end();
  let p = gpu.pass(into, clear, part);
  drawBackdrop(st, reading.cam, p, xs, k, size, [edge(0), oy * k, edge(xs.length), (oy + h * s) * k], live ? made : st.mapOf !== null);
  if (live) {
    if (made) xs.forEach((_, c) => {
      const x0 = Math.max(edge(c), 0), x1 = Math.min(edge(c + 1), size[0]), y0 = Math.max(oy * k, 0), y1 = Math.min((oy + h * s) * k, size[1]);
      if (x1 <= x0 || y1 <= y0) return;
      // With the marks of fire on the ground (none in a layer's view, or where no fire is known).
      const fire = st.fire?.groundBinds(gpu, look, frames[c], now, [x1 - x0, y1 - y0]);
      const rect = [x0, y0, x1 - x0, y1 - y0], binds = { ...lands[c]!, ...under, ...fire };
      if (!data) { p.draw('land', { rect, least, binds }, false); return; }
      p.end();
      const q = gpu.pass([into, ...data], undefined, part);
      q.draw('land', { rect, least, binds }, false);
      q.end();
      p = gpu.pass(into, undefined, part);
      if (target.copies && !target.copies.some(o => o.rect.join() === rect.join())) target.copies.push({ rect, frame: frames[c] });
    });
  } else if (st.mapOf) { const squares = st.squares()!; xs.forEach((_, c) => p.draw('earth', { rect: [edge(c), oy * k, edge(c + 1) - edge(c), h * s * k], binds: squares.binds(gpu, look) }, false)); }
  return p;
}

/** Draw into pass `p` (as `drawMap`) the background; where the map is drawn over it
 * (`covered`) only outside the map's rectangle `map` (x0, y0, x1, y1 px), which the map covers whole. */
function drawBackdrop(st: MapState, cam: Camera, p: Pass, xs: number[], k: number, size: number[], map: Rect, covered: boolean): void {
  const { s, ox, oy } = cam, { w, h } = st;
  const backdrop = new Uniforms(2).vec4(...openSea()).vec4(ox * k, oy * k, xs.length * w * s * k, h * s * k);
  const [W, H] = size, x0 = Math.min(Math.max(map[0], 0), W), x1 = Math.min(Math.max(map[2], x0), W);
  const y0 = Math.min(Math.max(map[1], 0), H), y1 = Math.min(Math.max(map[3], y0), H);
  const rects = covered ? [[0, 0, W, y0], [0, y1, W, H - y1], [0, y0, x0, y1 - y0], [x1, y0, W - x1, y1 - y0]] : [[0, 0, W, H]];
  for (const rect of rects) if (rect[2] > 0 && rect[3] > 0) p.draw('backdrop', { rect, binds: { [BIND.backdrop]: backdrop.buffer } }, false);
}

/** The time the fire's marks on the ground stand at, ms (the clock's, between.ts). */
export function fireTime(): number { return between.now().ms; }

/** The longest wait for an animation frame, ms (`nextFrame`). */
const FRAME_MOST_MS = 500;
/** Run `f` at the next animation frame, or after `FRAME_MOST_MS` where none comes (a browser holds them back in a
 * frame it deems out of view or idle, as Safari does in an iframe). */
export function nextFrame(f: () => void): void {
  const go = () => { schedule.cancel(timer); schedule.cancel(frame); f(); };
  const timer = schedule.after(FRAME_MOST_MS, go), frame = schedule.next(go);
}
