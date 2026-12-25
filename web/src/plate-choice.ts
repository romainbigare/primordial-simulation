// What the screen holds of the plates: for each cell of the screen (a plate's place at the depth shown, once a copy of a
// globe) the deepest plate resident that holds it with all its ancestors (`sourceOf`); and how much of the screen is covered and how
// soft. How sharp each part of it is shown is the focus field's (plate-focus.ts). Pure: no GPU, no DOM.
import { across, squaresOf } from './ground-types';
import type { Camera } from './gesture';
import { type Grid, type PlateAt, type Squares, levelsAt, ancestorAt, parentOf, squaresOfPlate, isBase } from './plate-grid';
import { PLATE_CHAIN } from './layout';

/** The screen: its camera (css px a square, the map's top-left corner), size, css px, the drawn pixels a css pixel, the
 * left edge of each copy of the map that shows (css px; one copy for an island, the copies of a globe's columns side by
 * side, as `drawMap`'s `xs`: `copiesOf`) and whether the map wraps (a globe); `then`: the camera a moment on, if it goes on as it goes
 * (`CameraMotion.ahead`; the camera itself at rest). */
export interface Screen { cam: Camera; then: Camera; w: number; h: number; dpr: number; copies: number[]; wrap: boolean }
/** The resident source of a cell: the plate's slot and place (-1 and null: none resident), and how many levels coarser than asked it is. */
export interface Source { slot: number; soft: number; at: PlateAt | null }
/** A cell of the screen: the plate at the depth shown, which copy of the map, and the finest plate resident that holds it. */
export interface Cell { at: PlateAt; copy: number; resident: Source }
/** The no source: the slot is -1. */
const NO_SOURCE: Source = { slot: -1, soft: Infinity, at: null };
/** How many levels soft `cover` counts apart: 0, 1, 2, 3 or more. */
export const SOFT_LEVELS = 4;
/** The area `cover` finds, relative to the screen's, below which a gap is rounding. */
const AREA_ROUNDING = 1e-9;

/** The way east `dx` squares on a map `w` squares across that repeats east and west, taken the shorter way round. */
export const nearWay = (dx: number, w: number): number => dx - Math.round(dx / w) * w;

/** The left edges of the copies of the map a screen of width `w` shows with `cam`: one for an island, the columns that
 * reach the screen for a globe. */
export function copiesOf(g: Grid, cam: Camera, w: number, wrap: boolean): number[] {
  if (!wrap) return [cam.ox];
  const width = g.map.w * cam.s, out: number[] = [];
  for (let c = Math.floor(-cam.ox / width); cam.ox + c * width < w; c++) out.push(cam.ox + c * width);
  return out;
}

/** The screen of the same map, `w` by `h`, seen with `cam` (and at rest). */
export function screenAt(g: Grid, sc: Screen, cam: Camera, w: number, h: number): Screen { return { ...sc, cam, then: cam, w, h, copies: copiesOf(g, cam, w, sc.wrap) }; }

/** The squares of the map that copy `copy` shows: west, north, east, south, clipped to the map; null where none. */
export function shownSquares(g: Grid, sc: Screen, copy: number): Squares | null {
  const s = sc.cam.s, x0 = Math.max(-sc.copies[copy] / s, 0), x1 = Math.min((sc.w - sc.copies[copy]) / s, g.map.w);
  const y0 = Math.max(-sc.cam.oy / s, 0), y1 = Math.min((sc.h - sc.cam.oy) / s, g.map.h);
  return x1 > x0 && y1 > y0 ? [x0, y0, x1, y1] : null;
}

/** Half-open plate bounds for one visible copy, shared by the clipmap and composition. */
export function plateBounds(g: Grid, sc: Screen, depth: number, copy: number): Squares | null {
  const shown = shownSquares(g, sc, copy);
  if (!shown) return null;
  const side = squaresOf(g.meta, g.map, depth), [nx, ny] = across(g.meta, g.map, depth);
  return [Math.floor(shown[0] / side), Math.floor(shown[1] / side), Math.min(Math.ceil(shown[2] / side), nx), Math.min(Math.ceil(shown[3] / side), ny)];
}

/** The plates of `depth` that lie under the screen, row by row, with the copy that shows each (a plate shows once in a copy). */
function visible(g: Grid, sc: Screen, depth: number): { at: PlateAt; copy: number }[] {
  const out: { at: PlateAt; copy: number }[] = [];
  sc.copies.forEach((_, copy) => {
    const r = plateBounds(g, sc, depth, copy);
    if (!r) return;
    for (let y = r[1]; y < r[3]; y++) for (let x = r[0]; x < r[2]; x++) out.push({ at: { depth, x, y }, copy });
  });
  return out;
}

/** The plates of `depth` under the screen, each once whatever its copies. */
export function cellsInView(g: Grid, sc: Screen, depth: number): PlateAt[] {
  const seen = new Set<string>();
  return visible(g, sc, depth).filter(({ at }) => { const key = `${at.x},${at.y}`; return !seen.has(key) && seen.add(key); }).map(({ at }) => at);
}

/** The depth a plate's window starts at: the plate `depth` is read with the `PLATE_CHAIN` - 1 plates above it, never above the first depth. */
function windowFrom(g: Grid, depth: number): number { return Math.max(g.meta.depths[0], depth - PLATE_CHAIN + 1); }

/** The window of the plate of `at`'s place at `depth`: its own place and the `PLATE_CHAIN` - 1 above it (all of them, where fewer lie above it). The one set a plate needs to be a source (`sourceOf`) and a cell needs to read it (the mirror, map-season.ts). */
export function windowOf(g: Grid, at: PlateAt, depth: number): PlateAt[] {
  const out: PlateAt[] = [];
  for (let d = windowFrom(g, depth); d <= depth; d++) out.push(ancestorAt(at, d));
  return out;
}

/** The source of the plate `at`: the deepest plate on its way down from the first depth whose window (`windowOf`) `slotOf` holds whole; slot -1, soft infinite: none. A plate with a gap in its window is not a source: two neighbours would then
 * show one level from plates of two different depths, and the picture would have an edge where they meet. */
export function sourceOf(g: Grid, at: PlateAt, slotOf: (p: PlateAt) => number | null): Source {
  const first = g.meta.depths[0];
  let source = NO_SOURCE, run = 0;
  for (let depth = first; depth <= at.depth; depth++) {
    const p = ancestorAt(at, depth), slot = slotOf(p);
    run = slot === null ? 0 : run + 1;
    if (slot !== null && run >= depth - windowFrom(g, depth) + 1) source = { slot, soft: at.depth - depth, at: p };
  }
  return source;
}

/** Every cell of the screen with its resident source: the cells are the plates at the depth the scale asks for (`levelsAt`), the source is the plate or its nearest ancestor `slotOf` holds. */
export function choose(g: Grid, sc: Screen, slotOf: (p: PlateAt) => number | null): Cell[] {
  const lv = levelsAt(g, sc.cam.s * sc.dpr);
  return visible(g, sc, lv.fine).map(({ at, copy }) => ({ at, copy, resident: sourceOf(g, at, slotOf) }));
}

/** What the screen lacks, as shares of its cells in view at the depth asked: `soft`, those with no plate held at that depth; `far`, those with none at their parent's either, so more than one level soft. */
export interface Softness { soft: number; far: number }
/** The softness of the screen `sc`, the plates held being those `best` names. */
export function softness(g: Grid, sc: Screen, best: (p: PlateAt) => number | null): Softness {
  const fine = levelsAt(g, sc.cam.s * sc.dpr).fine, cells = cellsInView(g, sc, fine);
  const soft = cells.filter(p => best(p) === null);
  const far = soft.filter(p => fine === g.meta.depths[0] || best(parentOf(p)) === null);
  return { soft: soft.length / Math.max(cells.length, 1), far: far.length / Math.max(cells.length, 1) };
}

/** The part of the screen a cell takes, css px (west, north, east, south), cut to the map and the screen; empty where
 * it lies outside. */
export function cellRect(g: Grid, sc: Screen, cell: Pick<Cell, 'at' | 'copy'>): Squares {
  const side = squaresOf(g.meta, g.map, cell.at.depth), s = sc.cam.s;
  const x0 = sc.copies[cell.copy] + Math.min(Math.max(cell.at.x * side, 0), g.map.w) * s;
  const x1 = sc.copies[cell.copy] + Math.min((cell.at.x + 1) * side, g.map.w) * s;
  const y0 = sc.cam.oy + Math.min(Math.max(cell.at.y * side, 0), g.map.h) * s, y1 = sc.cam.oy + Math.min((cell.at.y + 1) * side, g.map.h) * s;
  return [Math.max(x0, 0), Math.max(y0, 0), Math.min(x1, sc.w), Math.min(y1, sc.h)];
}

/** The area of a rectangle, 0 where it is empty. */
export function areaOf([x0, y0, x1, y1]: Squares): number { return Math.max(x1 - x0, 0) * Math.max(y1 - y0, 0); }

/** The area of the screen the map shows on, css px squared, that no resident source reaches (a cell with none,
 * or a part of the map no cell is made for), and the area by levels soft: 0, 1, 2, 3 or more (`SOFT_LEVELS`). */
export function cover(g: Grid, sc: Screen, cells: Cell[]): { uncoveredPx: number; softPx: number[] } {
  const softPx = new Array<number>(SOFT_LEVELS).fill(0);
  let uncovered = 0, celled = 0;
  for (const cell of cells) {
    const area = areaOf(cellRect(g, sc, cell));
    celled += area;
    if (cell.resident.slot < 0) uncovered += area; else softPx[Math.min(cell.resident.soft, SOFT_LEVELS - 1)] += area;
  }
  let expected = 0;
  sc.copies.forEach((_, copy) => { const shown = shownSquares(g, sc, copy); if (shown) expected += (shown[2] - shown[0]) * (shown[3] - shown[1]) * sc.cam.s ** 2; });
  const gap = expected - celled;
  return { uncoveredPx: uncovered + (gap > AREA_ROUNDING * Math.max(expected, 1) ? gap : 0), softPx };
}

/** Whether any of the squares `at` lie under the screen. */
export function squaresInView(g: Grid, sc: Screen, at: Squares): boolean {
  return sc.copies.some((_, copy) => {
    const shown = shownSquares(g, sc, copy);
    return shown !== null && at[0] < shown[2] && at[2] > shown[0] && at[1] < shown[3] && at[3] > shown[1];
  });
}

/** Whether any of the plate `p` lies under the screen. */
export function plateInView(g: Grid, sc: Screen, p: PlateAt): boolean { return squaresInView(g, sc, squaresOfPlate(g, p)); }

/** A base, mirror, or plate visible at the current level is needed now. */
export function immediatePlate(g: Grid, sc: Screen, at: PlateAt, mirror: boolean): boolean {
  return mirror || isBase(g, at) || (at.depth <= levelsAt(g, sc.cam.s * sc.dpr).fine && plateInView(g, sc, at));
}
