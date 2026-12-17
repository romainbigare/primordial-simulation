// Drawing the map into a layer of the plates' arrays: the background, and the live map or the map's squares (plate-draw.ts adds the plant cover).
import { Draw, Gpu, Pass, Target, Uniforms, notMade } from './gpu';
import type { MapLook } from './field-window';
import { BOOK, timed } from './cost';
import type { Moment } from './between';
import { frameOf, openSea } from './field-window';
import { leastOf } from './land-laws';
import type { Camera } from './gesture';
import type { PlateMotion } from './beat';
import type { MapState } from './map-state';
import type { Holds, Page } from './ground-types';
import { groundProgram, type Part } from './ground-parts';
import type { Rect } from './map-types';
import type { FieldsOf } from './map-version';
import { BIND } from './layout';
import type { CoverRecord } from './textures';

/** Where a draw of the map goes (`drawMap`): the target (a texture, or a layer of an array), what it is first filled with, the part of it drawn (x, y, w, h px),
 * the two targets beside it that the live map writes its moving water to (lib/motion.wgsl; a picture with no moving water gives two that nothing reads, so the live map is drawn one way only), and the places of the copies of
 * the map it draws (beat.ts `PlateMotion.copies`). */
export interface MapInto { into: Target; clear?: number[]; clip?: number[]; data: Target[]; copies?: PlateMotion['copies'] }

/** How a draw reads the map: the camera (css px a square, the map's corner), the page of ground tiles the live map's ground is read from
 * (`GroundTiles.pageFor`; null where the map has no ground) and what those tiles hold (`GroundTiles.holds`), the moment of the
 * world it is drawn at (a plate's slices all read the one the version gives: its share, its real time and the time its fire stands at), and the fields of the version it is drawn from. */
export interface Reading { cam: Camera; page: Page | null; holds: Holds | null; moment: Moment; cover: CoverRecord | null; land: number; fields: FieldsOf | null }

/** Draw into `target` (of `size` px, `k` px a css px, on a screen of `d` px a css px) the background, and the live
 * map or the map's squares (a copy at each of `xs`, css px, as `reading` says the camera lies); the live map only once its program is made, its detail chosen by the metres a pixel of `d` takes (land-laws.ts `leastOf`). The live map
 * writes its moving water to the data targets, in a pass of its own with the target. Returns the pass that goes on drawing into the target. */
export function drawMap(st: MapState, gpu: Gpu, target: MapInto, xs: number[], k: number, d: number, size: number[], reading: Reading): Pass {
  const { w, h, look } = st, { s, oy } = reading.cam, { moment } = reading;
  // Copies meet on whole pixels, so no thin line shows between them.
  const edge = (c: number) => Math.round((xs[0] + c * w * s) * k);
  if (st.land) st.land.drawn = d;
  const mpp = st.cellM / (s * k), seen = st.cellM / (s * d), under = timed(BOOK.landParts.under, () => (reading.cover ? st.layer?.under(reading.cover) : undefined));
  const made = st.land !== null && !notMade(gpu, ['land']).length, least = leastOf(seen);
  // Each copy is drawn over the part of the target it covers, so what a pixel reads of its place (`frameOf`) never
  // runs over more than the target's pixels.
  const frames = xs.map((_, c) => frameOf(edge(c), oy * k, mpp, seen));
  const lands = frames.map(f => (st.land && reading.page ? st.land.binds(gpu, look, f, reading.page, moment, reading.land) : undefined));
  const live = lands[0] && under;
  const { into, clear, clip: part, data } = target;
  gpu.pass(data, [0, 0, 0, 0], part).end();
  let p = gpu.pass(into, clear, part);
  drawBackdrop(st, reading.cam, p, xs, k, size, [edge(0), oy * k, edge(xs.length), (oy + h * s) * k], live ? made : reading.fields !== null);
  if (live) {
    if (made) xs.forEach((_, c) => {
      const x0 = Math.max(edge(c), 0), x1 = Math.min(edge(c + 1), size[0]), y0 = Math.max(oy * k, 0), y1 = Math.min((oy + h * s) * k, size[1]);
      if (x1 <= x0 || y1 <= y0) return;
      // With the marks of fire on the ground (none in a layer's view, or where no fire is known), of the animals' trails and of the tools; the program leaves out the parts the ground holds none of (ground-parts.ts).
      const rect = [x0, y0, x1 - x0, y1 - y0], fire = timed(BOOK.landParts.fire, () => ({ ...st.fire?.groundBinds(gpu, look, moment), ...st.trails?.binds(look.mode !== 'layer' ? frames[c] : null, [x1 - x0, y1 - y0], moment.share), ...st.blows?.binds(look.mode !== 'layer' ? frames[c] : null, [x1 - x0, y1 - y0], moment.share) }));
      const binds = { ...lands[c]!, ...under, ...fire };
      const needs: Part[] = [...(reading.holds ? st.land!.partsOf(reading.holds) : []), ...(marksIn(st, look, fire) ? ['marks' as const] : [])];
      p.end();
      const q = gpu.pass([into, ...data], undefined, part);
      q.draw(groundProgram(gpu, needs), { rect, least, binds }, false);
      q.end();
      p = gpu.pass(into, undefined, part);
      if (target.copies && !target.copies.some(o => o.rect.join() === rect.join())) target.copies.push({ rect, frame: frames[c] });
    });
  } else if (reading.fields) { const squares = st.squaresOf(reading.fields)!; xs.forEach((_, c) => p.draw('earth', { rect: [edge(c), oy * k, edge(c + 1) - edge(c), h * s * k], binds: squares.binds(gpu, look) }, false)); }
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

/** Whether a draw's ground holds marks (ground-parts.ts `Part`): fire is known to the page in this view, or the bindings of the trails (BIND.trails) or of the tools' marks (BIND.blows) hold a segment: the count the shader reads (lib/trail.wgsl, lib/blows.wgsl) is the first number of each. */
function marksIn(st: MapState, look: MapLook, binds: Draw['binds']): boolean {
  const count = (bind: number) => binds[bind] instanceof ArrayBuffer && new Float32Array(binds[bind] as ArrayBuffer, 0, 1)[0] > 0;
  return (st.fire?.holdsGround(look) ?? false) || count(BIND.trails) || count(BIND.blows);
}
