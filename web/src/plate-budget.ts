// How many plates the arrays must hold: the plates the version shown keeps and the version pending is drawn beside (docs/handover.md 8.5), for the
// largest screen the page can have. The need is found with the plate rules themselves (the focus field, its chains, the mirror), on a nominal island, over
// every zoom and a few places of the camera. Pure: no GPU, no DOM.
import { Focus } from './plate-focus';
import { type Screen, cellsInView, choose } from './plate-choice';
import { BASE_DEPTHS, type Grid, type PlateAt, gridOf, levelsAt } from './plate-grid';
import { across, keyOf } from './ground-types';
import { mirrorOf } from './map-season';

/** The nominal island: 32 squares of 2 km across, plates of 256 texels, ground depths 5 (the whole map in four plates a side) to 11. */
const NOMINAL = { meta: { size: 256, gutter: 1, depths: [3, 11] }, map: { w: 32, h: 32, cell_m: 2000, square_depth: 0 }, mostPxPerSquare: 80 * 2000 * 2 };
/** The metres a css pixel is across, from the nearest zoom the page allows to a zoom that shows the whole island: every quarter octave. */
const ZOOM_M_PX = { nearest: 0.02, farthest: 200, octaveSteps: 4 };
/** The places of the camera tried (squares from the island's corner): the middle, and others that cut the plates' places unevenly. */
const PLACES: [number, number][] = [[16, 16], [16.37, 9.21], [3.1, 28.6], [21.77, 12.9], [9.5, 20.43], [0.6, 0.6]];

/** The plates the screen of `w` x `h` css pixels at `dpr` needs held: twice the most plates its mirror holds (the shown version's and the pending one's) and the base, which both keep. */
export function slotsNeeded(w: number, h: number, dpr: number): number {
  const g = gridOf(NOMINAL.meta as Grid['meta'], NOMINAL.map, NOMINAL.mostPxPerSquare, 0), d0 = g.meta.depths[0];
  let base = 0;
  for (let depth = d0; depth < d0 + BASE_DEPTHS; depth++) { const [nx, ny] = across(g.meta, g.map, depth); base += nx * ny; }
  let most = 0;
  for (let m = ZOOM_M_PX.nearest; m <= ZOOM_M_PX.farthest; m *= 2 ** (1 / ZOOM_M_PX.octaveSteps)) {
    for (const [x, y] of PLACES) most = Math.max(most, mirrorSize(g, nominalScreen(x, y, NOMINAL.map.cell_m / m, w, h, dpr)));
  }
  return 2 * most + base;
}

/** The plates in the mirror of the screen `sc`, when the plates held are the cells' ways down from the first depth. */
function mirrorSize(g: Grid, sc: Screen): number {
  const { fine } = levelsAt(g, sc.cam.s * sc.dpr), keys = new Set<number>();
  for (const c of cellsInView(g, sc, fine)) for (let d = g.meta.depths[0]; d <= fine; d++) keys.add(keyOf(d, c.x >> (fine - d), c.y >> (fine - d)));
  const held = (p: PlateAt): number | null => (keys.has(keyOf(p.depth, p.x, p.y)) ? 1 : null), focus = new Focus();
  focus.step(g, sc, choose(g, sc, held), held, 0);
  return mirrorOf(g, focus.field, held).length;
}

/** A screen of `w` x `h` css pixels that shows the squares from (`x`, `y`) at `s` css pixels a square. */
function nominalScreen(x: number, y: number, s: number, w: number, h: number, dpr: number): Screen {
  const cam = { s, ox: -x * s, oy: -y * s };
  return { cam, then: cam, w, h, dpr, copies: [-x * s], wrap: false };
}

/** The share of the colour array's layers each of the water arrays holds, and the layers past the plates' that hold the plates lit: only plates in view that hold moving water (a river, a lake) need numbers. */
export const WATER_SHARE = 0.28;

/** The layers of the colour array that hold `slots` plates beside the water's share. */
export function layersFor(slots: number): number {
  let total = Math.ceil(slots / (1 - WATER_SHARE));
  while (total - Math.max(2, Math.round(total * WATER_SHARE)) < slots) total++;
  return total;
}
