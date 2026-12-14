// What the screen shows of the plates: for each cell of the screen (a plate's place at the depth shown, once a copy of a
// globe) the plate that holds its picture, itself or its nearest resident ancestor, for the finer depth and the coarser one
// of the mix; and how much of the screen is covered and how soft. Pure: no GPU, no DOM.
import { across, squaresOf } from './ground-types';
import type { Camera } from './gesture';
import { type Grid, type PlateAt, type Squares, levelsAt, parentOf, squaresOfPlate } from './plate-grid';

/** The screen: its camera (css px a square, the map's top-left corner), size, css px, the drawn pixels a css pixel, the
 * left edge of each copy of the map that shows (css px; one copy for an island, the copies of a globe's columns side by
 * side, as `drawMap`'s `xs`: `copiesOf`) and whether the map wraps (a globe). */
export interface Screen { cam: Camera; w: number; h: number; dpr: number; copies: number[]; wrap: boolean }
/** Where a cell reads its picture: the plate's slot and place (-1 and null: none resident), the part of that plate's content it reads (0 to 1
 * across and down, the gutter outside), and how many levels coarser than asked it is. */
export interface Source { slot: number; uv: Squares; soft: number; at: PlateAt | null }
/** A cell of the screen: the plate at the depth shown, which copy of the map, the sources of its finer and coarser depths
 * and the weight of the coarser; and the source it feathers into (`edge`, none: slot -1) along the sides in `feather` (`FEATHER`). */
export interface Cell { at: PlateAt; copy: number; fine: Source; coarse: Source; mix: number; edge: Source; feather: number }
/** The sides of a cell (a bit each in `Cell.feather`) where the cell beside it shows a softer source: west, north, east, south. */
export const FEATHER = { west: 1, north: 2, east: 4, south: 8 } as const;
/** The no source: the slot is -1. */
const NO_SOURCE: Source = { slot: -1, uv: [0, 0, 1, 1], soft: Infinity, at: null };
/** How many levels soft `cover` counts apart: 0, 1, 2, 3 or more. */
export const SOFT_LEVELS = 4;
/** The area `cover` finds, relative to the screen's, below which a gap is rounding. */
const AREA_ROUNDING = 1e-9;

/** The left edges of the copies of the map a screen of width `w` shows with `cam`: one for an island, the columns that
 * reach the screen for a globe. */
export function copiesOf(g: Grid, cam: Camera, w: number, wrap: boolean): number[] {
  if (!wrap) return [cam.ox];
  const width = g.map.w * cam.s, out: number[] = [];
  for (let c = Math.floor(-cam.ox / width); cam.ox + c * width < w; c++) out.push(cam.ox + c * width);
  return out;
}

/** The screen of the same map, `w` by `h`, seen with `cam`. */
export function screenAt(g: Grid, sc: Screen, cam: Camera, w: number, h: number): Screen { return { ...sc, cam, w, h, copies: copiesOf(g, cam, w, sc.wrap) }; }

/** The squares of the map that copy `copy` shows: west, north, east, south, clipped to the map; null where none. */
function shownSquares(g: Grid, sc: Screen, copy: number): Squares | null {
  const s = sc.cam.s, x0 = Math.max(-sc.copies[copy] / s, 0), x1 = Math.min((sc.w - sc.copies[copy]) / s, g.map.w);
  const y0 = Math.max(-sc.cam.oy / s, 0), y1 = Math.min((sc.h - sc.cam.oy) / s, g.map.h);
  return x1 > x0 && y1 > y0 ? [x0, y0, x1, y1] : null;
}

/** The plates of `depth` that lie under the screen, row by row, with the copy that shows each (a plate shows once in a copy). */
function visible(g: Grid, sc: Screen, depth: number): { at: PlateAt; copy: number }[] {
  const side = squaresOf(g.meta, g.map, depth), [nx, ny] = across(g.meta, g.map, depth), out: { at: PlateAt; copy: number }[] = [];
  sc.copies.forEach((_, copy) => {
    const shown = shownSquares(g, sc, copy);
    if (!shown) return;
    const x0 = Math.floor(shown[0] / side), x1 = Math.min(Math.ceil(shown[2] / side), nx) - 1;
    const y0 = Math.floor(shown[1] / side), y1 = Math.min(Math.ceil(shown[3] / side), ny) - 1;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push({ at: { depth, x, y }, copy });
  });
  return out;
}

/** The plates of `depth` under the screen, each once whatever its copies. */
export function cellsInView(g: Grid, sc: Screen, depth: number): PlateAt[] {
  const seen = new Set<string>();
  return visible(g, sc, depth).filter(({ at }) => { const key = `${at.x},${at.y}`; return !seen.has(key) && seen.add(key); }).map(({ at }) => at);
}

/** The source of the plate `at`: itself, or its nearest ancestor `slotOf` holds (slot -1, soft infinite: none); the search starts
 * `from` levels up. */
function sourceOf(g: Grid, at: PlateAt, slotOf: (p: PlateAt) => number | null, from = 0): Source {
  let p = at;
  for (let up = 0; up < from && p.depth > g.meta.depths[0]; up++) p = parentOf(p);
  for (let up = from; p.depth >= g.meta.depths[0]; up++, p = parentOf(p)) {
    const slot = slotOf(p);
    if (slot === null) continue;
    const size = 2 ** -up, x0 = (at.x - p.x * 2 ** up) * size, y0 = (at.y - p.y * 2 ** up) * size;
    return { slot, uv: [x0, y0, x0 + size, y0 + size], soft: up, at: p };
  }
  return NO_SOURCE;
}

/** Every cell of the screen with its two sources: the cells are the plates at the finer depth the scale asks for
 * (`levelsAt`), the finer source is the plate or its nearest ancestor `slotOf` holds, the coarser the same from the parent up (or the
 * finer where the grid ends); each reads the part of its plate the cell covers. */
export function choose(g: Grid, sc: Screen, slotOf: (p: PlateAt) => number | null): Cell[] {
  const lv = levelsAt(g, sc.cam.s * sc.dpr);
  return visible(g, sc, lv.fine).map(({ at, copy }) => {
    const fine = sourceOf(g, at, slotOf), coarse = lv.coarse < lv.fine ? sourceOf(g, at, slotOf, 1) : fine;
    return { at, copy, fine, coarse, mix: lv.mix, edge: NO_SOURCE, feather: 0 };
  });
}

/** The cells with the sides where a cell beside them shows a softer source, and the source they feather into there: their own
 * plate's ancestor at the level of the softest of those neighbours (or the nearest above it that `slotOf` holds). A cell with no
 * such neighbour, or no such ancestor, keeps its sides hard. */
export function feathered(g: Grid, cells: Cell[], slotOf: (p: PlateAt) => number | null): Cell[] {
  const soft = new Map<string, number>(), key = (c: number, x: number, y: number) => `${c},${x},${y}`;
  for (const c of cells) soft.set(key(c.copy, c.at.x, c.at.y), activeOf(c).soft);
  const sides: [number, number, number][] = [[FEATHER.west, -1, 0], [FEATHER.north, 0, -1], [FEATHER.east, 1, 0], [FEATHER.south, 0, 1]];
  return cells.map(c => {
    const own = activeOf(c).soft;
    if (c.fine.slot < 0 || (c.mix > 0 && c.coarse.slot < 0)) return c;
    let feather = 0, most = own;
    for (const [bit, dx, dy] of sides) {
      const next = soft.get(key(c.copy, c.at.x + dx, c.at.y + dy));
      if (next !== undefined && next > own && next !== Infinity) { feather |= bit; most = Math.max(most, next); }
    }
    const edge = feather ? sourceOf(g, c.at, slotOf, most) : NO_SOURCE;
    return edge.slot < 0 ? c : { ...c, edge, feather };
  });
}

/** The source a cell shows most of, and its levels coarser than the depth asked of it. */
export function activeOf(cell: Cell): Source { return cell.mix < 0.5 ? cell.fine : cell.coarse; }

/** The part of the screen a cell takes, css px (west, north, east, south), cut to the map and the screen; empty where
 * it lies outside. */
export function cellRect(g: Grid, sc: Screen, cell: Cell): Squares {
  const side = squaresOf(g.meta, g.map, cell.at.depth), s = sc.cam.s;
  const x0 = sc.copies[cell.copy] + Math.min(Math.max(cell.at.x * side, 0), g.map.w) * s;
  const x1 = sc.copies[cell.copy] + Math.min((cell.at.x + 1) * side, g.map.w) * s;
  const y0 = sc.cam.oy + Math.min(Math.max(cell.at.y * side, 0), g.map.h) * s, y1 = sc.cam.oy + Math.min((cell.at.y + 1) * side, g.map.h) * s;
  return [Math.max(x0, 0), Math.max(y0, 0), Math.min(x1, sc.w), Math.min(y1, sc.h)];
}

/** The area of a rectangle, 0 where it is empty. */
export function areaOf([x0, y0, x1, y1]: Squares): number { return Math.max(x1 - x0, 0) * Math.max(y1 - y0, 0); }

/** The area of the screen the map shows on, css px squared, that no resident source reaches (a cell whose source is missing,
 * or a part of the map no cell is made for), and the area by levels soft: 0, 1, 2, 3 or more (`SOFT_LEVELS`). */
export function cover(g: Grid, sc: Screen, cells: Cell[]): { uncoveredPx: number; softPx: number[] } {
  const softPx = new Array<number>(SOFT_LEVELS).fill(0);
  let uncovered = 0, celled = 0;
  for (const cell of cells) {
    const area = areaOf(cellRect(g, sc, cell));
    celled += area;
    const missing = (cell.mix < 1 && cell.fine.slot < 0) || (cell.mix > 0 && cell.coarse.slot < 0);
    if (missing) uncovered += area; else softPx[Math.min(activeOf(cell).soft, SOFT_LEVELS - 1)] += area;
  }
  let expected = 0;
  sc.copies.forEach((_, copy) => { const shown = shownSquares(g, sc, copy); if (shown) expected += (shown[2] - shown[0]) * (shown[3] - shown[1]) * sc.cam.s ** 2; });
  const gap = expected - celled;
  return { uncoveredPx: uncovered + (gap > AREA_ROUNDING * Math.max(expected, 1) ? gap : 0), softPx };
}

/** Whether any of the plate `p` lies under the screen. */
export function plateInView(g: Grid, sc: Screen, p: PlateAt): boolean {
  const side = squaresOf(g.meta, g.map, p.depth), x0 = p.x * side, x1 = (p.x + 1) * side;
  return sc.copies.some((_, copy) => {
    const shown = shownSquares(g, sc, copy);
    return shown !== null && x0 < shown[2] && x1 > shown[0] && p.y * side < shown[3] && (p.y + 1) * side > shown[1];
  });
}

/** Octaves the screen grows about its middle at the least, to look for the plates it could reach: a ring for a pan. */
export const RING_OCTAVES = 0.5;

/** The reach of plate `p` from the camera, in octaves: how many levels coarser than the depth shown it is, less one (a parent shows well), or how many octaves the screen must grow about its middle
 * to touch it, the larger. 0: a plate of the depth shown, or the coarser of the mix, under the screen. A plate finer than the depth shown, or past the ring its depth is wanted in (the screen grown by
 * the octaves of the zoom out that shows the depth one level soft, at least `RING_OCTAVES`), has no reach (Infinity): no plate is wanted there. One number orders what is drawn next (least first)
 * and what is given up (most first), and a plate is wanted exactly where it has reach. */
export function reach(g: Grid, sc: Screen, p: PlateAt): number { return squaresReach(g, sc, squaresOfPlate(g, p), levelsAt(g, sc.cam.s * sc.dpr).fine - p.depth); }

/** The reach (`reach`) of the squares `at`, `coarser` depths coarser than the depth shown (a tile of the trees reads at the depth shown: 0). */
export function squaresReach(g: Grid, sc: Screen, at: Squares, coarser: number): number {
  const s = sc.cam.s, [x0, y0, x1, y1] = at;
  const midX = (sc.w / 2 - sc.copies[0]) / s, midY = (sc.h / 2 - sc.cam.oy) / s;
  const gap = (mid: number, lo: number, hi: number) => Math.max(lo - mid, mid - hi, 0);
  const dx = sc.wrap ? Math.min(...[-1, 0, 1].map(k => gap(midX, x0 + k * g.map.w, x1 + k * g.map.w))) : gap(midX, x0, x1);
  const growth = Math.max(dx / (sc.w / (2 * s)), gap(midY, y0, y1) / (sc.h / (2 * s))), octaves = growth > 1 ? Math.log2(growth) : 0;
  return coarser < 0 || octaves > Math.max(coarser - 1, RING_OCTAVES) ? Infinity : Math.max(coarser - 1, octaves, 0);
}
