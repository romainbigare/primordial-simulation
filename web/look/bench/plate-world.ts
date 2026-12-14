// The made-up plates of the plates' bench (plates.ts): a map of 64 x 64 squares whose plates (depth d is 64 / 2^d squares across) hold a
// picture that is one function of the world, `texelAt`, read at the texel of the plate's own depth: a flat colour for each depth, a little
// noise in each texel, a grid every 64 texels (not on a border), and the depth as a number in the middle of the plate. A plate's gutter holds
// the texels of the plate beside it, so a seam anywhere shows as a break in the grid or in the noise. Which plates are resident, which cells
// the screen is cut into and the weights of the zoom's mix are made up here too (the page's own come from plate-choice.ts).
import type { Placing } from '../../src/plate-compose';
import type { Cell, Screen, Source } from '../../src/plate-choice';
import { PLATE_SIDE, type PlateAt } from '../../src/plate-grid';
import { squaresOf } from '../../src/ground-types';
import { PLATE_GUTTER, PLATE_PX } from '../../src/layout';
import type { Gpu, Texture } from '../../src/gpu';

/** The plates as stored: content and gutter. */
export const SIDE = PLATE_SIDE;
/** The map: 64 squares across and down, a plate of depth 0 holds all of it. */
export const MAP_SQUARES = 64;
export const PLACING: Placing = {
  meta: { size: MAP_SQUARES, gutter: PLATE_GUTTER, depths: [0, 8], step_most: 0, along_wrap: 0, row: 0, kind_row: 0, place_row: 0, dead_row: 0, walls: [0, 0, 0] },
  map: { w: MAP_SQUARES, h: MAP_SQUARES, cell_m: 1000, square_depth: 0 },
};
/** The finest depth of the plates the screen is cut into. */
export const TOP_DEPTH = 8;
/** Every plate down to this depth is resident; below it, only those that touch the window `NEAR_SQUARES` (squares: west, north, east, south), down to `NEAR_DEPTH`. */
const ALL_DEPTH = 3, NEAR_DEPTH = 5, NEAR_SQUARES = [24, 24, 40, 40];
/** A plate is shown stretched by at most this many drawn px a texel and shrunk to half of it; the mix with its parent runs over `MIX_OCTAVES` of zoom below the half. */
export const SOFTEST_PX = 1.25, MIX_OCTAVES = 0.3;
/** The layers of the plates' arrays. */
export const LAYERS = 192;

export const squaresAcross = (depth: number): number => squaresOf(PLACING.meta, PLACING.map, depth);
const keyOf = (p: PlateAt): string => `${p.depth}/${p.x}/${p.y}`;
const parentOf = (p: PlateAt): PlateAt => ({ depth: p.depth - 1, x: p.x >> 1, y: p.y >> 1 });

/** The digits' shapes, five columns by seven rows. */
const FONT = ['01110 10001 10011 10101 11001 10001 01110', '00100 01100 00100 00100 00100 00100 01110', '01110 10001 00001 00110 01000 10000 11111', '11110 00001 00001 01110 00001 00001 11110', '00010 00110 01010 10010 11111 00010 00010', '11111 10000 11110 00001 00001 10001 01110', '00110 01000 10000 11110 10001 10001 01110', '11111 00001 00010 00100 01000 01000 01000', '01110 10001 10001 01110 10001 10001 01110', '01110 10001 10001 01111 00001 00010 01100'].map(s => s.split(' '));
/** A digit's font cell is this many texels, and the grid's lines lie every `GRID` texels, `GRID_AT` in. */
const DOT = 6, GRID = 64, GRID_AT = 32;
/** The noise's size, bytes either way. */
const NOISE = 14;

/** 32 bits that depend on `a`, `b` and `c` alone. */
function hash(a: number, b: number, c: number): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** The colour of each depth, bytes: a hue of its own. */
const TINTS = Array.from({ length: TOP_DEPTH + 1 }, (_, depth) => {
  const hue = (depth * 47) % 360, f = (n: number) => { const k = (n + hue / 30) % 12; return 0.5 - 0.3 * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [255 * f(0), 255 * f(8), 255 * f(4)];
});

/** Whether texel (lx, ly) of a plate of `depth` (0..255 across its content) lies on the number of its depth. */
function onNumber(depth: number, lx: number, ly: number): boolean {
  const glyph = FONT[depth], w = 5 * DOT, h = 7 * DOT, x = lx - (PLATE_PX - w) / 2, y = ly - (PLATE_PX - h) / 2;
  return x >= 0 && y >= 0 && x < w && y < h && glyph[Math.floor(y / DOT)][Math.floor(x / DOT)] === '1';
}

/** The three bytes of colour of texel (gx, gy) of the world at `depth`, counted from the map's corner: of any plate that holds it. */
export function texelAt(depth: number, gx: number, gy: number): [number, number, number] {
  const lx = ((gx % PLATE_PX) + PLATE_PX) % PLATE_PX, ly = ((gy % PLATE_PX) + PLATE_PX) % PLATE_PX;
  if (onNumber(depth, lx, ly)) return [255, 255, 255];
  const side = squaresAcross(depth) / PLATE_PX, ramp = 0.8 + 0.2 * Math.sin(0.9 * (gx + 0.5) * side) * Math.sin(0.7 * (gy + 0.5) * side);
  const noise = (((hash(gx, gy, depth) & 0xffff) / 0xffff) * 2 - 1) * NOISE, line = lx % GRID === GRID_AT || ly % GRID === GRID_AT ? 0.55 : 1;
  const t = TINTS[depth], at = (c: number) => Math.max(0, Math.min(255, Math.round(line * c * ramp + noise)));
  return [at(t[0]), at(t[1]), at(t[2])];
}

/** The four bytes of the trees' depth of texel (gx, gy) at `depth`: whatever tells one texel from every other. */
export function depthAt(depth: number, gx: number, gy: number): [number, number, number, number] {
  const h = hash(gx, gy, depth + 977);
  return [h & 255, (h >>> 8) & 255, (h >>> 16) & 255, (h >>> 24) & 255];
}

/** The plates that are resident: all of the first depths, and those near the window of the finer ones. */
function residents(): PlateAt[] {
  const out: PlateAt[] = [];
  for (let depth = 0; depth <= NEAR_DEPTH; depth++) {
    const side = squaresAcross(depth), n = Math.ceil(MAP_SQUARES / side);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const near = x * side < NEAR_SQUARES[2] && (x + 1) * side > NEAR_SQUARES[0] && y * side < NEAR_SQUARES[3] && (y + 1) * side > NEAR_SQUARES[1];
      if (depth <= ALL_DEPTH || near) out.push({ depth, x, y });
    }
  }
  return out;
}

/** The plates' arrays on `gpu` and the layer of each resident plate. */
export interface Plates { colour: Texture; depth: Texture; slots: Map<string, number> }

/** The bytes of plate `p` as stored (`SIDE` square, rows top first), `of` giving a texel's four bytes from its place in the world; a gutter that is
 * `edge` repeats the content's edge texels instead of holding the world's (a plate made with no gutter). */
function layerOf(p: PlateAt, of: (depth: number, gx: number, gy: number) => number[], edge: boolean): Uint8Array {
  const out = new Uint8Array(4 * SIDE * SIDE), last = PLATE_PX - 1;
  for (let ty = 0; ty < SIDE; ty++) for (let tx = 0; tx < SIDE; tx++) {
    const lx = tx - PLATE_GUTTER, ly = ty - PLATE_GUTTER, c = of(p.depth, p.x * PLATE_PX + (edge ? Math.max(0, Math.min(last, lx)) : lx), p.y * PLATE_PX + (edge ? Math.max(0, Math.min(last, ly)) : ly));
    out.set(c.length === 3 ? [...c, 255] : c, 4 * (ty * SIDE + tx));
  }
  return out;
}

/** The made-up plates written into two arrays of `LAYERS` layers: the colours (`edge`: no gutter) and the trees' depth bytes. */
export function makePlates(gpu: Gpu, edge: boolean): Plates {
  const colour = gpu.texture(edge ? 'plates, no gutter' : 'plates', SIDE, SIDE, 'rgba8unorm', LAYERS), depth = gpu.texture('plates depth', SIDE, SIDE, 'rgba8unorm', LAYERS);
  const slots = new Map<string, number>();
  residents().forEach((p, slot) => {
    slots.set(keyOf(p), slot);
    gpu.write(colour, layerOf(p, texelAt, edge), 0, slot);
    gpu.write(depth, layerOf(p, depthAt, false), 0, slot);
  });
  return { colour, depth, slots };
}

/** The source of plate `p`: the plate itself, or the nearest of its ancestors that is resident, `up` levels above `p` first (`up` 1: from its parent). */
function sourceOf(p: PlateAt, slots: Map<string, number>, up: number): Source {
  let steps = up, a = p;
  for (let k = 0; k < up; k++) a = parentOf(a);
  while (!slots.has(keyOf(a))) { a = parentOf(a); steps++; }
  const size = 2 ** steps, x = p.x % size, y = p.y % size;
  return { slot: slots.get(keyOf(a))!, uv: [x / size, y / size, (x + 1) / size, (y + 1) / size], soft: steps, at: a };
}

/** The drawn px a texel of `depth` takes on screen `sc`. */
export const texelPx = (sc: Screen, depth: number): number => (sc.cam.s * sc.dpr * squaresAcross(depth)) / PLATE_PX;

/** The weight of the coarse source at a plate shown at `z` drawn px a texel: 0 above the soft end of the range, 1 at the end of the band below it. */
export function weightAt(z: number): number {
  const lo = SOFTEST_PX / 2, t = Math.max(0, Math.min(1, (z - lo) / (lo * 2 ** MIX_OCTAVES - lo)));
  return 1 - t * t * (3 - 2 * t);
}

/** The cells of the screen `sc`: the plates of the depth shown that touch the map in view, each with its fine and coarse source and the mix. */
export function cellsFor(sc: Screen, slots: Map<string, number>): Cell[] {
  let depth = 1;
  while (depth < TOP_DEPTH && texelPx(sc, depth) > SOFTEST_PX) depth++;
  const side = squaresAcross(depth), k = sc.cam.s * sc.dpr, ox = sc.copies[0] * sc.dpr, oy = sc.cam.oy * sc.dpr, n = Math.ceil(MAP_SQUARES / side);
  const span = (o: number, size: number): [number, number] => [Math.max(0, Math.floor((-o / k) / side)), Math.min(n - 1, Math.floor(((size * sc.dpr - o) / k) / side))];
  const [x0, x1] = span(ox, sc.w), [y0, y1] = span(oy, sc.h), mix = weightAt(texelPx(sc, depth)), cells: Cell[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const at = { depth, x, y };
    cells.push({ at, copy: 0, fine: sourceOf(at, slots, 0), coarse: sourceOf(at, slots, 1), mix, edge: { slot: -1, uv: [0, 0, 1, 1], soft: Infinity, at: null }, feather: 0 });
  }
  return cells;
}
