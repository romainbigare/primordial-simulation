// What is read back from the card: the map composed, the map's classes, and the ground window the waves read.
import { Gpu, Uniforms, notMade } from './gpu';
import type { FieldWindow } from './field-window';
import type { MapState } from './map-state';
import type { GroundWindow, MapPicture } from './map-types';
import type { Page } from './ground-types';
import { between } from './between';
import { screenOf } from './map-plan';
import { shownOf, shownSlots } from './map-compose';
import { BIND } from './layout';

/** The window's heights blurred over `WINDOW_BLUR` texels either way (a box, along each axis): the tiles it is read from are
 * of different depths, and a step between two is no shore. The bytes of `data` (`GroundWindow`), made anew. */
function smoothHeights(data: Uint8Array, n: number): Uint8Array {
  const out = data.slice(), h = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) h[i] = data[4 * i] * 256 + data[4 * i + 1];
  for (const along of [true, false]) {
    const was = h.slice();
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let sum = 0;
      for (let d = -WINDOW_BLUR; d <= WINDOW_BLUR; d++) sum += was[(along ? y : Math.min(Math.max(y + d, 0), n - 1)) * n + (along ? Math.min(Math.max(x + d, 0), n - 1) : x)];
      h[y * n + x] = sum / (2 * WINDOW_BLUR + 1);
    }
  }
  for (let i = 0; i < n * n; i++) { const v = Math.round(h[i]); out[4 * i] = v >> 8; out[4 * i + 1] = v & 255; }
  return out;
}
const WINDOW_BLUR = 3;

/** A window is asked for `WINDOW_MARGIN` times as wide as the view, and asked for again where it is more than
 * `WINDOW_COARSEST` times as wide as the view. */
const WINDOW_MARGIN = 1.3, WINDOW_COARSEST = 3;
/** A window is read again where the ground's tiles changed since it was drawn (`Land.contents`), no oftener than this, ms. */
const WINDOW_REFRESH_MS = 1500;

/** The map as the screen shows it (its plates, with no live layer over them), composed into a texture of the canvas's pixels and
 * read back from the card (the GPU's canvas itself is cleared once shown); null: nothing is whole yet. */
export async function composedPicture(st: MapState): Promise<MapPicture | null> {
  const gpu = st.gpu, g = st.grid, shown = st.versions.shown, { compose, arrays } = st;
  if (!gpu || !g || !shown || !compose || !arrays) return null;
  const direct = !!st.land && shown.look.startsWith('earth,');
  const sc = screenOf(st, g);
  if (direct) sc.dpr = st.dpr();
  const w = Math.round(sc.w * sc.dpr), h = Math.round(sc.h * sc.dpr), view = shownOf(st, g, shownSlots(st, g));
  if (!view && !direct) return null;
  const t = gpu.texture('picture', w, h, 'rgba8unorm', 1, 1, true);
  if (direct && !st.landscape.draw(gpu, st, sc, st.versions.pending?.look === shown.look ? st.versions.pending : shown, t)) { gpu.drop(t); return null; }
  if (view) compose.screen(gpu, arrays.colour, direct ? arrays.colour : arrays.litColour, arrays.snow,
    direct ? view : { ...view, cells: arrays.litCells(view.cells) }, sc, 1, t, st.season.binds(gpu, st.layer, shown.cover, st.globe !== null), direct);
  gpu.submit();
  const data = await gpu.read(t);
  gpu.drop(t);
  return { w, h, data, box: [0, 0, sc.w, sc.h] };
}

/**
 * THE GROUND LOOK'S ACCESSOR for what draws over the map on a GPU of its own (the waves, wave.wgsl; a card's textures are
 * not shared between contexts): the ground's fine height and standing liquid over `rect` (m from the map's north-west
 * corner: its west, north, width and height), as the map itself reads them (shaders/lib/land_cells.wgsl `ground_at`: the
 * tiles the page shows, at the depth drawn), `n` x `n` texels. Returns the last window read (null before the first), which
 * may be of another rect; asks for a new one, drawn with the next frame and read back, where that does not hold `rect`
 * or is much coarser. Call it every frame from the overlay.
 */
export function groundWindow(st: MapState, rect: [number, number, number, number], n: number): GroundWindow | null {
  const got = st.windowGot;
  const covers = got !== null && got.n === n && rect[0] >= got.rect[0] && rect[1] >= got.rect[1] && rect[0] + rect[2] <= got.rect[0] + got.rect[2]
    && rect[1] + rect[3] <= got.rect[1] + got.rect[3] && got.rect[2] <= WINDOW_COARSEST * rect[2]
    && (got.ground === st.land?.contents(between.ground()) || performance.now() - got.at < WINDOW_REFRESH_MS);
  if (!covers && !st.windowBusy && !st.windowAsk) {
    const grow = (WINDOW_MARGIN - 1) / 2;
    st.windowAsk = { rect: [rect[0] - grow * rect[2], rect[1] - grow * rect[3], WINDOW_MARGIN * rect[2], WINDOW_MARGIN * rect[3]], n };
  }
  return got;
}

/** The page of the ground a window of `rect` (m: west, north, width, height) is read through: at the depth whose texel is no larger
 * than the window's own, under the squares it holds. */
function windowPage(st: MapState, rect: GroundWindow['rect'], n: number): Page {
  const { meta, map } = st.land!.tiles, [d0, d1] = meta.depths, wide = rect[2] / map.cell_m;
  const depth = Math.min(Math.max(map.square_depth + Math.ceil(Math.log2(Math.max(n / wide, 1e-9))), d0), d1);
  return st.land!.tiles.pageFor(depth, [rect[0] / map.cell_m, rect[1] / map.cell_m, (rect[0] + rect[2]) / map.cell_m, (rect[1] + rect[3]) / map.cell_m]);
}

/** Draw the ground window asked for (`groundWindow`) and read it back, once the card can (the program is made, the ground's
 * tiles and laws are on it). The promise settles when the read completes. */
export function readWindow(st: MapState, gpu: Gpu): Promise<void> | null {
  if (notMade(gpu, ['shore']).length) return null;
  const ask = st.windowAsk!, ground = st.land?.lawBinds(gpu, windowPage(st, ask.rect, ask.n), between.ground());
  if (!ground) return null;
  st.windowAsk = null;
  if (st.windowTex?.w !== ask.n) {
    if (st.windowTex) gpu.drop(st.windowTex);
    st.windowTex = gpu.texture('shore', ask.n, ask.n, 'rgba8unorm', 1, 1, true);
  }
  const p = gpu.pass(st.windowTex);
  p.draw('shore', { rect: [0, 0, ask.n, ask.n], binds: { ...ground, [BIND.window]: new Uniforms(1).vec4(...ask.rect).buffer } }, false);
  p.end();
  st.windowBusy = true;
  const tiles = st.land?.contents(between.ground()) ?? '', at = performance.now(), generation = st.readGeneration;
  const current = () => st.readGeneration === generation && !st.gpu?.lost();
  return gpu.read(st.windowTex).then(data => {
    if (current()) st.windowGot = { rect: ask.rect, n: ask.n, data: smoothHeights(data, ask.n), ground: tiles, at };
  }).finally(() => { if (current()) st.windowBusy = false; });
}

/** Draw the classes of the map's squares, a pixel a square, and hand them to those that asked. */
export async function readClasses(st: MapState, gpu: Gpu, map: FieldWindow): Promise<void> {
  const asked = st.asked, { w, h, look, mapOf, readGeneration } = st;
  st.asked = [];
  let classes: Uint8Array | null = null;
  try {
    if (st.classes?.w !== w || st.classes.h !== h) {
      if (st.classes) gpu.drop(st.classes);
      st.classes = gpu.texture('classes', w, h, 'rgba8unorm', 1, 1, true);
    }
    const p = gpu.pass(st.classes);
    p.draw('class', { rect: [0, 0, w, h], binds: map.binds(gpu, look) }, false);
    p.end();
    const rgba = await gpu.read(st.classes);
    if (st.readGeneration === readGeneration && st.mapOf === mapOf && st.look === look && !st.gpu?.lost()) {
      classes = Uint8Array.from({ length: w * h }, (_, i) => rgba[4 * i]);
    }
  } catch (error) {
    reportError(error);
  } finally {
    asked.forEach(accept => accept(classes));
  }
}
