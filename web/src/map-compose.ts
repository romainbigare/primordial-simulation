// Putting the pictures on the screen: each picture where the camera puts its squares, over the map's background, its moving
// water lit at the real time now, the live layer over the newest.
import { Gpu, HeldGpu, Texture, Uniforms } from './gpu';
import { openSea } from './field-window';
import { BEAT_EARLY } from './ticks';
import { MOVE_REST_MS } from './map-policy';
import { betweenSoon, liveFps, waterLive } from './map-clock';
import type { MapState } from './map-state';
import type { Pic } from './map-types';
import { BIND } from './layout';
import { spend } from './cost';

/** The share by which a picture shown at the size it was drawn may seem smaller by rounding alone (`compose`). */
const ROUNDED = 1e-6;

/** A picture covers the map in view for `backed` where it falls short of it by no more than this many css px. */
const COVERED_PX = 1;

/** The live layer is not drawn again by its own beat while it was drawn within this share of its step (the water's beat draws it too). */
const LIVE_FRESH = 0.5;

/** Draw the water's light at the real time now over the last picture drawn, and show it in its place; whether it was
 * drawn. A card still drawing the last frame leaves the beat out. */
export function beatNow(st: MapState): boolean {
  const gpu = st.gpu, last = st.last;
  if (!gpu || !st.land || !last?.motion || gpu.busy || st.fade) return false;
  const before = st.beat.litAt(last.t);
  compose(st, gpu, [last], 1, null, true);
  gpu.submit();
  return st.beat.litAt(last.t) !== before;
}

/** Pictures `pics`, each with its moving water lit at the real time now where the water moves (`waterLive`) and the
 * light it shows is a step old (`WaterPace`), or at once (`now`): each in place of its picture the texture its last
 * beat was drawn into, where it has one. While the view moves no beat is drawn (its frames stay light on the card). */
function lit(st: MapState, gpu: HeldGpu, pics: Pic[], now: boolean): Pic[] {
  const land = st.land, look = st.lookKey(), at = performance.now();
  if (!land) return pics;
  const due = now || (at - st.movedAt >= MOVE_REST_MS && waterLive(st)), step = BEAT_EARLY * 1000 / st.beat.pace.fps();
  return pics.map(p => {
    if (!p.motion || p.look !== look) return p;
    if (due && (now || at - (st.beat.litAt(p.t) ?? -Infinity) >= step)) st.beat.draw(gpu, land, p.t, p.motion, st.cellM);
    const anim = st.beat.shownOf(p.t);
    // (A beat's texture has one level: shown smaller, it reads that.)
    return anim ? { ...p, t: anim, mipped: true } : p;
  });
}

/** Whether a beat of the live layer is being timed on the card. */
let beatTiming = false;

/** Draw the live layer anew over the last picture, as the water's beat does (`compose`), unless it was drawn within
 * `LIVE_FRESH` of its step, the card is busy (it is drawn at the next), a whole map is due or being drawn (it shows the
 * live layer itself), a picture is coming in or the view moves (each frame of those draws it). */
export function liveFrame(st: MapState): void {
  const gpu = st.gpu, last = st.last;
  if (!gpu || !last || last.look !== st.lookKey()) return;
  if (st.gpuDue || st.fade || performance.now() - st.movedAt < MOVE_REST_MS || gpu.busy) return;
  if (performance.now() - st.liveAt < LIVE_FRESH * 1000 / liveFps(st)) return;
  // (A beat is timed on the card, one at a time: the animals' pace steps down by it, pace.ts `GaitPace`.)
  const timer = beatTiming ? null : gpu.timer();
  if (timer) beatTiming = true;
  gpu.begin();
  compose(st, gpu, [last], 1);
  gpu.submit();
  spend('live beats', 1);
  timer?.end().then(ms => { beatTiming = false; if (ms !== null) st.live.timed(ms); });
}

/** Pictures `pics` with those that fill what the last of them leaves bare of the map in view put behind them, the
 * widest first: the whole map, the floor, the rings about the view and the strips drawn as it moved (`fillBare`). None
 * where the last covers the map in view, so a view at rest draws no more than its one picture. */
export function backed(st: MapState, pics: Pic[]): Pic[] {
  const top = pics[pics.length - 1];
  if (!top) return pics;
  const { s, ox, oy } = st.cam, look = st.lookKey(), x0 = ox + top.x * s, y0 = oy + top.y * s;
  const seen = [Math.max(0, ox), Math.max(0, oy), Math.min(st.cv.clientWidth, ox + st.w * s), Math.min(st.cv.clientHeight, oy + st.h * s)];
  if (x0 <= seen[0] + COVERED_PX && y0 <= seen[1] + COVERED_PX && x0 + top.w * s >= seen[2] - COVERED_PX && y0 + top.h * s >= seen[3] - COVERED_PX) return pics;
  return [...[st.floor, st.whole, ...[...st.rings].reverse(), ...st.fills].filter((p): p is Pic => p !== null && p.look === look), ...pics];
}

/** Draw on the screen, or into texture `into` of the screen's size, pictures `pics`, each over the last, where the
 * camera puts the squares they hold now, over the map's background; the last of them covering what is under it by
 * `alpha`. Each fades out towards its edges that lie inside the screen (picture.wgsl), so a picture never ends on a
 * line. */
export function compose(st: MapState, gpu: HeldGpu, pics: Pic[], alpha: number, into: Texture | null = null, beatNow = false): void {
  // (On the screen each picture shows its moving water as it stands now, `lit`.)
  const shown = into ? pics : lit(st, gpu, backed(st, pics), beatNow);
  const d = st.drawnDpr(), { s, ox, oy } = st.cam, q = gpu.pass(into, [...openSea(), 1]);
  let top: number[] = [];
  shown.forEach((p, i) => {
    // (Shown smaller than it was drawn, the picture reads its mip levels: made the first time.)
    if (!p.mipped && p.t.w > p.w * s * d * (1 + ROUNDED)) { gpu.mipmap(p.t); p.mipped = true; }
    const r = [(ox + p.x * s) * d, (oy + p.y * s) * d, p.w * s * d, p.h * s * d], { rect, src, keep } = reach(st, p, r, d);
    q.draw('picture', { rect, src, alpha: i === shown.length - 1 ? alpha : 1, binds: { [BIND.picture]: p.t, [BIND.pictureSampler]: 'smooth', [BIND.keep]: keep.buffer } }, true);
    top = r;
  });
  q.end();
  // (The live layer is drawn over the screen, over the newest picture: its trees hide what stands behind them.)
  if (!into && pics.length) drawLive(st, gpu, pics[pics.length - 1], top);
}

/** Draw the live layer over the screen, which `compose` just drew picture `pic` on at `rect` (px: x, y, w, h), as the
 * camera stands now: from the page's own clock, never faded. The next frame of it is the timer's (`ticks`). */
function drawLive(st: MapState, gpu: Gpu, pic: Pic, rect: number[]): void {
  const { s, ox, oy } = st.cam, d = st.drawnDpr(), waiting: string[] = [];
  if (st.land) st.land.drawn = d;
  const frame = { gpu, ox, oy, s, d, w: st.cv.clientWidth, h: st.cv.clientHeight, map: { w: st.w, h: st.h, cellM: st.cellM }, layerView: st.look.mode === 'layer', waiting };
  st.live.draw(gpu, frame, { rect, trees: st.live.treesIn(pic.drawn) });
  st.liveWaiting = waiting.length > 0;
  st.liveAt = performance.now();
  betweenSoon(st);
}

/** Where picture `p`, drawn at `r` (px: x, y, w, h), is drawn on a screen of `d` px a css px: past each of its sides
 * that is the map's edge out to the screen's edge while the map is drawn out to them (a globe's east and west edges
 * wrap), with the part of the source that rectangle reads and the part of the picture that holds the map (uv). */
function reach(st: MapState, p: Pic, r: number[], d: number): { rect: number[]; src: number[]; keep: Uniforms } {
  if (!st.fillScreen) return { rect: r, src: [0, 0, 1, 1], keep: new Uniforms(2).vec4(0, 0, 1, 1).vec4(...openSea(), 1) };
  const W = st.cv.clientWidth * d, H = st.cv.clientHeight * d, ew = st.globe === null;
  const keep = new Uniforms(2).vec4(ew ? Math.max(0, -p.x / p.w) : 0, Math.max(0, -p.y / p.h), ew ? Math.min(1, (st.w - p.x) / p.w) : 1, Math.min(1, (st.h - p.y) / p.h)).vec4(...openSea(), 1);
  const x0 = ew && p.x <= 0 ? Math.min(r[0], 0) : r[0], y0 = p.y <= 0 ? Math.min(r[1], 0) : r[1];
  const x1 = ew && p.x + p.w >= st.w ? Math.max(r[0] + r[2], W) : r[0] + r[2], y1 = p.y + p.h >= st.h ? Math.max(r[1] + r[3], H) : r[1] + r[3];
  return { rect: [x0, y0, x1 - x0, y1 - y0], src: [(x0 - r[0]) / r[2], (y0 - r[1]) / r[3], (x1 - r[0]) / r[2], (y1 - r[1]) / r[3]], keep };
}
