// Putting the plates on the screen: the cells of the plates kept (and, while a refresh fades in, of the plates it shows) composed from the plates' arrays in two instanced draws (plate-compose.ts), the live layer drawn over them with the
// trees' depth the plates hold, so what stands in front of an animal hides it.
import type { HeldGpu } from './gpu';
import { BOOK, spend } from './cost';
import { between } from './between';
import { openSea } from './field-window';
import { type Cell, choose, cover, feathered } from './plate-choice';
import type { Screen } from './plate-choice';
import type { Grid, PlateAt } from './plate-grid';
import type { MapState } from './map-state';
import { freshSlot, screenPage } from './map-plan';
import { behind } from './map-version';
import { strays } from './map-season';

/** The cells of the screen `sc` as `slotOf` names the plates: each its plate, or its nearest ancestor `slotOf` names, shown at the frame (the least recently used plate goes first). */
export function cellsOf(st: MapState, g: Grid, sc: Screen, slotOf: (p: PlateAt) => number | null): Cell[] {
  const shown = (p: PlateAt) => { const slot = slotOf(p); if (slot !== null) st.arrays?.touch(slot, st.frames); return slot; };
  return feathered(g, choose(g, sc, shown), shown);
}

/** The cells of the plates kept (the screen at rest and moving). */
export function keptCells(st: MapState, g: Grid, sc: Screen): Cell[] { return cellsOf(st, g, sc, p => st.store.best(p)); }

/** What the screen shows, in the area of the screen no source reaches and the area by levels soft: of the plates kept. */
export function screenCover(st: MapState, g: Grid, sc: Screen): { uncoveredPx: number; softPx: number[] } {
  return cover(g, sc, st.versions.shown ? choose(g, sc, p => st.store.best(p)) : []);
}

/** Compose the screen `sc` from the plates of the version shown, over the open sea; while the version pending fades in, then the plates it names (those drawn aside and the kept it does not draw again) over them by the share the fade has
 * come to, so each pixel is the blend of exactly the two versions. The trees' depth, which cannot blend, is the version's with the larger share. Then the live layer over it, as the camera stands now. Nothing is composed before the first version is whole. */
export function composeScreen(st: MapState, gpu: HeldGpu, g: Grid, sc: Screen): void {
  const { versions, compose, arrays, store } = st, now = performance.now();
  const shown = versions.shown, pending = versions.pending;
  if (!shown || !arrays || !compose) return;
  gpu.warmCanvas();
  const draws = gpu.draws, fading = versions.fading(), share = versions.faded(now);
  const kept = keptCells(st, g, sc), next = fading ? cellsOf(st, g, sc, p => freshSlot(st, g, p)) : null;
  compose.screen(gpu, arrays.colour, arrays.litCells(kept), sc, 1, null);
  if (next) compose.screen(gpu, arrays.colour, arrays.litCells(next), sc, share, null);
  const trees = compose.trees(gpu, arrays.trees, arrays.treeCells(next && share >= versions.half() ? next : kept), sc);
  spend(BOOK.drawCalls, gpu.draws - draws);
  st.onScreen = { strays: strays(kept, slot => behind(g, store.slot(slot)!, shown)) + (next ? strays(next, slot => behind(g, store.slot(slot)!, pending!)) : 0), fading, share, frame: st.composed };
  drawLive(st, gpu, g, sc, trees);
  st.composed++;
}

/** Clear the screen to the open sea (no plate is whole yet). */
export function clearScreen(gpu: HeldGpu): void { gpu.pass(null, [...openSea(), 1]).end(); }

/** Draw the live layer over the screen composed just before, whose trees' depth is `trees`. */
function drawLive(st: MapState, gpu: HeldGpu, g: Grid, sc: Screen, trees: import('./gpu').Texture): void {
  const { s, ox, oy } = sc.cam, d = sc.dpr;
  if (st.land) { st.land.drawn = d; st.land.screen = screenPage(st, g, sc); }
  const frame = { gpu, ox, oy, s, d, w: sc.w, h: sc.h, map: { w: st.w, h: st.h, cellM: st.cellM }, layerView: st.look.mode === 'layer', moment: between.now() };
  st.live.draw(gpu, frame, { rect: [0, 0, Math.round(sc.w * d), Math.round(sc.h * d)], trees });
}
