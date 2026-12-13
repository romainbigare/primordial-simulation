// Putting the plates on the screen: the cells of the version shown (and, while a world change fades in, of the one it comes
// in over) composed from the plates' arrays in two instanced draws (plate-compose.ts), the live layer drawn over them with the
// trees' depth the plates hold, so what stands in front of an animal hides it.
import type { HeldGpu } from './gpu';
import { BOOK, spend } from './cost';
import { between } from './between';
import { openSea } from './field-window';
import { type Cell, choose, cover, feathered } from './plate-choice';
import type { Screen } from './plate-choice';
import type { Grid, PlateAt } from './plate-grid';
import type { MapState } from './map-state';
import { screenPage } from './map-plan';

/** The cells of the screen `sc` for version `version`: each its plate, or its nearest ancestor the store holds whole, shown at
 * `frame` (the least recently used plate goes first). */
export function cellsOf(st: MapState, g: Grid, sc: Screen, version: number): Cell[] {
  const { store } = st;
  const slotOf = (p: PlateAt) => { const slot = store.best(p, version); if (slot !== null) { store.touch(slot, st.frames); st.arrays?.touch(slot, st.frames); } return slot; };
  return feathered(g, choose(g, sc, slotOf), slotOf);
}

/** What the screen shows, in the area of the screen no source reaches and the area by levels soft: of the version shown. */
export function screenCover(st: MapState, g: Grid, sc: Screen): { uncoveredPx: number; softPx: number[] } {
  const shown = st.versions.shown;
  return cover(g, sc, shown ? choose(g, sc, p => st.store.best(p, shown.id)) : []);
}

/** Compose the screen `sc` from the plates of the version shown: over the open sea, and where a world change fades in, the
 * version it comes in over fully, then the shown one by the share the fade has come to. Then the live layer over it, as the
 * camera stands now (from the page's own clock, never faded). Nothing is composed before the first version is whole. */
export function composeScreen(st: MapState, gpu: HeldGpu, g: Grid, sc: Screen): void {
  const { versions, compose, arrays } = st, shown = versions.shown;
  if (!shown || !arrays || !compose) return;
  CANVAS_PROGRAMS.forEach(name => gpu.warmCanvas(name));
  const now = performance.now(), cells = cellsOf(st, g, sc, shown.id), draws = gpu.draws;
  if (versions.old) compose.screen(gpu, arrays.colour, arrays.litCells(cellsOf(st, g, sc, versions.old.id)), sc, 1, null);
  compose.screen(gpu, arrays.colour, arrays.litCells(cells), sc, versions.old ? versions.faded(now) : 1, null);
  const trees = compose.trees(gpu, arrays.trees, arrays.treeCells(cells), sc);
  spend(BOOK.drawCalls, gpu.draws - draws);
  drawLive(st, gpu, g, sc, trees);
  st.composed++;
}

/** The programs that draw into the canvas: the plates, and the live layers' (a program made and not yet drawn there is drawn once at the start of a frame that composes, before its clear, `Gpu.warmCanvas`). */
const CANVAS_PROGRAMS = ['plates', 'members', 'lines', 'signs', 'flames', 'moving_flood'];

/** Clear the screen to the open sea (no plate is whole yet). */
export function clearScreen(gpu: HeldGpu): void { gpu.pass(null, [...openSea(), 1]).end(); }

/** Draw the live layer over the screen composed just before, whose trees' depth is `trees`. */
function drawLive(st: MapState, gpu: HeldGpu, g: Grid, sc: Screen, trees: import('./gpu').Texture): void {
  const { s, ox, oy } = sc.cam, d = sc.dpr;
  if (st.land) { st.land.drawn = d; st.land.screen = screenPage(st, g, sc); }
  const frame = { gpu, ox, oy, s, d, w: sc.w, h: sc.h, map: { w: st.w, h: st.h, cellM: st.cellM }, layerView: st.look.mode === 'layer', moment: between.live() };
  st.live.draw(gpu, frame, { rect: [0, 0, Math.round(sc.w * d), Math.round(sc.h * d)], trees });
}
