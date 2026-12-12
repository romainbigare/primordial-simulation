// The pictures of the area about the view at rest, shown under the last picture as the view moves, so it moves over less
// detail, never over nothing, and the whole map's picture.
import { schedule } from './schedule';
import type { HeldGpu, Texture } from './gpu';
import type { Camera } from './gesture';
import { drawInto, nextFrame, tilesOf } from './map-drawing';
import { drawingInto, sized } from './map-pictures';
import { picOf } from './map-types';
import type { MapState } from './map-state';

/** The pictures of the area about a view at rest (`MapView.rings`) are these many times its width, each at the screen's
 * pixels (but those drawn with the view's detail, `RING_AS_VIEW_SCALE`): so a view that moves out meets one at most
 * three times softer than the last, and the whole map's picture only once it is far (none is drawn that is no sharper
 * than it). They are drawn once the view has rested `AROUND_REST_MS`, in the order `AROUND_ORDER`, a tile each time
 * the card is free; the whole map's picture is `WHOLE_PX` px across (22 MB with its mip levels at most), drawn in
 * tiles too, second after the floor. Each is drawn again only where the camera or the look moved, the player changed the world, or
 * the world's frames moved on and it is older than `AROUND_EVERY_MS` (`aroundGood`): the flow's signs and the flames
 * that move in it alone never make it stale. */
export const RINGS = [2, 6, 18, 54];
/** The indices of the whole map's picture and of the floor among the pictures about the view (after the rings). */
const AROUND_WHOLE = RINGS.length, AROUND_FLOOR = RINGS.length + 1;
const AROUND_REST_MS = 100, WHOLE_PX = 2048, AROUND_EVERY_MS = 20000;
/** The floor (`MapView.floor`) is this many px across its longer side: the whole map's picture at an eighth of its pixels, in
 * one tile; the detail it is drawn with is the whole map's, so a picture over it changes the sharpness, not the colour. */
const FLOOR_PX = 256;
/** The rings no wider than this many times the view are drawn with the detail of the view's own pixels (`around`):
 * the plants a pan shows in them are those the view shows, only softer, so none comes and goes as the screen passes
 * from one picture to the next. A wider ring takes its detail by its own pixels: at the view's, it would decide the
 * square of its width as many marks. */
const RING_AS_VIEW_MOST = 2;
/** Those rings are drawn at this share of the screen's pixels along each axis (`drawAround`): a
 * quarter of the pixels, so one costs about what a ring with its own detail does; shown under the last picture as a
 * pan moves it, softer only. */
const RING_AS_VIEW_SCALE = 0.5;
/** The order the pictures about the view are drawn in (`drawAround`), as indices of `RINGS` (its length: the whole
 * map's picture, then the floor): the floor and the whole map first, which cover any move of the view; then the
 * nearest ring with its own detail, which is cheap and covers a short pan; then the rings with the view's detail,
 * which cost more; then the wider rings. */
const AROUND_ORDER = (() => {
  const all = RINGS.map((_, i) => i), own = all.filter(i => RINGS[i] > RING_AS_VIEW_MOST);
  return [AROUND_FLOOR, AROUND_WHOLE, own[0], ...all.filter(i => RINGS[i] <= RING_AS_VIEW_MOST), ...own.slice(1)];
})();
/** On a slow card, one whose whole frame at the screen's pixels takes more than `AROUND_SLOW_MS` (`Pace.fullMs`, a
 * phone's close in), only the floor, the whole map's picture, the nearest ring (the view's own detail, a quarter of
 * its pixels: a pan reveals ground drawn moments before) and the nearest ring with its own detail are drawn about the
 * view (`AROUND_SLOW_ORDER`): the others cost it seconds after every gesture, which the next gesture would wait behind. */
const AROUND_SLOW_MS = 100;
const AROUND_SLOW_ORDER = [AROUND_FLOOR, AROUND_WHOLE, AROUND_ORDER[3], AROUND_ORDER[2]];

/** Once the view has rested `AROUND_REST_MS`, draw the pictures shown under the last as the view moves, a tile each
 * time the card is free (`drawAround`), those not still good. A move puts them off (the floor and the whole map go on
 * at the next rest where they stopped); a new frame of the same view leaves the run under way to go on. */
export function aroundSoon(st: MapState): void {
  const { s, ox, oy } = st.cam, key = [s, ox, oy, st.cv.clientWidth, st.cv.clientHeight, st.lookKey(), st.aroundGen].join();
  if (key === st.aroundFor) return;
  schedule.cancel(st.aroundTimer);
  const run = ++st.aroundRun;
  st.aroundFor = key;
  // (A ring a slow card does not draw is let go: kept, it would show an older world as the view moves.)
  st.aroundOrder = st.pace.fullMs > AROUND_SLOW_MS ? AROUND_SLOW_ORDER : AROUND_ORDER;
  RINGS.forEach((_, i) => { if (!st.aroundOrder.includes(i)) st.rings[i] = null; });
  st.aroundTimer = schedule.after(AROUND_REST_MS, () => drawAround(st, run, 0, null));
}

/** What picture `a` about the view (`around`) is drawn for, as text: its camera and size, the look, and the changes
 * of the world that make every one stale (`aroundGen`). */
function aroundKey(st: MapState, a: Around): string {
  return [a.cam.s, a.cam.ox, a.cam.oy, a.k, a.seen, a.w, a.h, st.lookKey(), st.aroundGen].join();
}

/** Whether picture `i` about the view (`RINGS`, then the whole map), drawn as `a` would draw it, is still good at
 * `now`: drawn for the same (`aroundKey`), and of the world's frame shown or younger than `AROUND_EVERY_MS`. */
function aroundGood(st: MapState, i: number, a: Around, now: number): boolean {
  const o = st.aroundOf[i], pic = i < RINGS.length ? st.rings[i] : i === AROUND_WHOLE ? st.whole : st.floor;
  return pic !== null && pic !== undefined && o?.key === aroundKey(st, a) && (o.frame === st.frames || now - o.at <= AROUND_EVERY_MS);
}

/** Picture `i` about the view as `around` gives it. */
type Around = { cam: Camera; k: number; seen: number; w: number; h: number };

/** A picture about the view the run is drawing: what it is drawn for (`aroundKey`), the tiles still to draw
 * (`tilesOf`) and whether all drawn so far had their programs. */
interface Part { key: string; tiles: number[][]; ok: boolean }

/** Draw the next tile of picture `i` about the view (`around`, `a`: what it is drawn as), into the spare texture of its
 * size: `part` is its own (null: begin it, or take up the tiles of the floor's or the whole map's `aroundPart` where
 * it is drawn for the same key). Once its last tile is drawn (and all had their programs) it replaces the picture
 * shown. What was drawn, and the part left (null: none, or none was needed); nothing is sent to the card. */
function drawTile(st: MapState, gpu: HeldGpu, i: number, a: Around, part: Part | null, now: number): { drew: boolean; part: Part | null } {
  const key = aroundKey(st, a), kept = i >= RINGS.length;
  // (One spare of each size: the rings with the view's detail, the other rings, the whole map, the floor.)
  const spare = i === AROUND_FLOOR ? 3 : i === AROUND_WHOLE ? 2 : RINGS[i] <= RING_AS_VIEW_MOST ? 0 : 1;
  if (!part && kept && st.aroundPart[i]?.key === key) part = st.aroundPart[i];
  if (!part) {
    if (aroundGood(st, i, a, now)) return { drew: false, part: null };
    st.spares[spare] = sized(st, gpu, st.spares[spare], a.w, a.h, 'around');
    part = { key, tiles: tilesOf(st, a.w, a.h), ok: true };
  }
  if (kept) st.aroundPart[i] = part;
  const t = st.spares[spare]!;
  drawingInto(st, gpu, t);
  part.ok = drawInto(st, gpu, t, a.cam, a.k, a.seen, part.tiles.shift()) && part.ok;
  if (part.tiles.length) return { drew: true, part };
  if (kept) st.aroundPart[i] = null;
  if (part.ok) showAround(st, i, a, t, spare, now);
  return { drew: true, part: null };
}

/** Texture `t`, drawn whole as picture `i` about the view (`a`), is shown from now, in place of the one it replaces (which
 * becomes the spare of its size, `spare`). */
function showAround(st: MapState, i: number, a: Around, t: Texture, spare: number, now: number): void {
  const pic = picOf(t, a.cam, a.k, st.lookKey());
  if (i < RINGS.length) st.rings[i] = pic; else if (i === AROUND_WHOLE) st.whole = pic; else st.floor = pic;
  st.aroundOf[i] = { key: aroundKey(st, a), at: now, frame: st.frames };
  [st.aroundTex[i], st.spares[spare]] = [t, st.aroundTex[i] ?? null];
}

/** Draw the floor now, whole, if there is none (the first frame shown, a lost card): one small tile, drawn in the frame
 * that needs it, so a view that moves at once finds the map under it, never the page's sea. The caller sends it. */
export function ensureFloor(st: MapState, gpu: HeldGpu): void {
  const a = st.floor ? null : around(st, AROUND_FLOOR);
  if (!a) return;
  st.spares[3] = sized(st, gpu, st.spares[3], a.w, a.h, 'around');
  drawingInto(st, gpu, st.spares[3]);
  if (drawInto(st, gpu, st.spares[3], a.cam, a.k, a.seen)) showAround(st, AROUND_FLOOR, a, st.spares[3], 3, performance.now());
}

/** While the view moves and the card is free, draw a tile of the whole map's picture, if it is not drawn or is stale
 * (a move stops the run at rest, `stopPictures`; its part stays, `aroundPart`): a long gesture, or one right after the
 * page opens, does not wait for a rest to have it. Whether a tile was drawn (the caller sends it). */
export function aroundWhileMoving(st: MapState, gpu: HeldGpu): boolean {
  const a = gpu.busy ? null : around(st, AROUND_WHOLE);
  return !!a && drawTile(st, gpu, AROUND_WHOLE, a, null, performance.now()).drew;
}

/** Draw the next tile of the picture of step `step` of `aroundOrder`, of those shown under the last as the view
 * moves (`around`), then go on once the card is free. `part` is the picture's own (null: none begun). Nothing where
 * the view moved since run `run` began; a sharp picture being drawn stops the rings, not the floor and the whole map,
 * which are the ones that cover any move. The floor's and the whole map's part stays in `aroundPart` where the run
 * stops: they do not depend on the camera, so the next rest goes on at the next tile (a ring is drawn anew for its
 * camera). A frame of the view that is due goes first: no tile is sent while one is (each tile waits for the card, and
 * so does the frame; the tiles, woken first, would take the card from it every time, and the view would show nothing
 * new till the last ring was drawn: minutes on a slow card). */
function drawAround(st: MapState, run: number, step: number, part: Part | null): void {
  const gpu = st.gpu, now = performance.now(), i = st.aroundOrder[step];
  if (run !== st.aroundRun) return;
  if (!gpu || (st.sharpening && i !== AROUND_WHOLE && i !== AROUND_FLOOR) || now - st.movedAt < AROUND_REST_MS || i === undefined) { st.aroundFor = ''; return; }
  if (gpu.busy || st.gpuDue) { gpu.idle().then(() => nextFrame(() => drawAround(st, run, step, part))); return; }
  const a = around(st, i);
  const then = (to: number, left: Part | null) => gpu.idle().then(() => nextFrame(() => drawAround(st, run, to, left)));
  const tile = a ? drawTile(st, gpu, i, a, part, now) : { drew: false, part: null };
  if (!tile.drew) { drawAround(st, run, step + 1, null); return; }
  gpu.submit();
  then(tile.part ? step : step + 1, tile.part);
}

/** Picture `i` of those shown under the last as the view moves: its camera, its pixels a css pixel, the pixels of the
 * screen a css pixel its detail is chosen by, and its size, px; null where none is drawn. The area about the view
 * `RINGS[i]` times its width at the screen's pixels (none where the whole map's picture is as sharp: its ring is let
 * go), with the view's own detail at `RING_AS_VIEW_SCALE` of the screen's pixels up to `RING_AS_VIEW_MOST`, then the whole
 * map, then the floor. */
function around(st: MapState, i: number): Around | null {
  const wide = Math.max(st.w, st.h), d = st.drawnDpr();
  if (i < RINGS.length) {
    // About the view's middle, `n` times as many squares across.
    const n = RINGS[i], { s, ox, oy } = st.cam, cw = st.cv.clientWidth / 2, ch = st.cv.clientHeight / 2;
    const asView = n <= RING_AS_VIEW_MOST, r = asView ? RING_AS_VIEW_SCALE : 1;
    if ((s / n) * d * r <= WHOLE_PX / wide) { st.rings[i] = null; return null; }
    // (A css pixel of the ring takes n of the view's: at n times the screen's pixels, the ring's metres a pixel of
    // detail are the view's.)
    const seen = asView ? n * d : d, w = Math.round(st.gpuCv!.width * r), h = Math.round(st.gpuCv!.height * r);
    return { cam: { s: s / n, ox: cw - (cw - ox) / n, oy: ch - (ch - oy) / n }, k: (d * w) / st.gpuCv!.width, seen, w, h };
  }
  const px = i === AROUND_FLOOR ? FLOOR_PX : WHOLE_PX;
  return { cam: { s: px / wide, ox: 0, oy: 0 }, k: 1, seen: 1, w: Math.round((px * st.w) / wide), h: Math.round((px * st.h) / wide) };
}
