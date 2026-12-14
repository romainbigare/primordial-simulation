// The plates' bench's checks of a composed screen (plates.ts), made on the bytes read back from the card: what each pixel of the map should
// show is worked out from the world alone (`texelAt`, `depthAt`) at the pixel's own place, never from the cells' numbers, so a seam, a shifted
// gutter or a wrong layer anywhere shows as a difference.
import type { Screen } from '../../src/plate-choice';
import type { Composition } from '../../src/plate-compose';
import { levelAt } from '../../src/plate-focus';
import { PLATE_CHAIN, PLATE_PX } from '../../src/layout';
import { MAP_SQUARES, depthAt, squaresAcross, texelAt } from './plate-world';

/** The sea's colour the bench sets (a pixel that is this, and lies in the map, is bare backdrop). */
const isMagenta = (b: Uint8Array, o: number): boolean => b[o] > 250 && b[o + 1] < 5 && b[o + 2] > 250;
/** A pixel is on a border when its centre is within this many px of the edge of a plate. */
const BORDER_PX = 1;
/** A level counts as one the card may round either way when it lies within this of the middle between two chain entries (the card's lattice is 16-bit). */
const EDGE_LEVEL = 2e-2;
/** A texel's place counts as one the card may round either way when it lies within this share of a texel of its edge. */
const EDGE_TEXEL = 2e-3;

/** What was found on one screen. */
export interface Found {
  magentaInside: number; magentaOutside: number; pixelsInside: number;
  /** The most any channel of a pixel of the map differs from the world's own colour: over all of them, and over those on a border. */
  colourMost: number; borderMost: number; borderPixels: number;
  depthMismatch: number; depthAmbiguous: number; depthPixels: number;
}

/** The value at texel place `p` (texels from the map's corner) of the texels of `depth`, read bilinearly as the card reads them. */
function bilinear(depth: number, px: number, py: number): number[] {
  const x = px - 0.5, y = py - 0.5, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, out = [0, 0, 0];
  for (const [dx, dy, w] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) {
    const c = texelAt(depth, x0 + dx, y0 + dy);
    for (let k = 0; k < 3; k++) out[k] += w * c[k];
  }
  return out;
}

/** The distance in px from square coordinate `v` to the nearest edge of a plate `side` squares across, at `k` px a square. */
const toEdge = (v: number, side: number, k: number): number => Math.min(v % side, side - (v % side)) * k;

/** Check the pixels `shot` (the colours) and `trees` (the trees' depth bytes), `w` x `h` px, rows top first, composed from `view` on `sc`: each pixel shows the plates of its chain at the floor and ceiling
 * of its level (the field's `levelAt`, worked out here on the CPU: the card reads the same level from the lattice), and its trees' depth is that of the plate of the chain nearest the level. */
export function check(sc: Screen, view: Composition, shot: Uint8Array, trees: Uint8Array, w: number, h: number): Found {
  const { cells, field } = view;
  const k = sc.cam.s * sc.dpr, ox = sc.copies[0] * sc.dpr, oy = sc.cam.oy * sc.dpr;
  const found: Found = { magentaInside: 0, magentaOutside: 0, pixelsInside: 0, colourMost: 0, borderMost: 0, borderPixels: 0, depthMismatch: 0, depthAmbiguous: 0, depthPixels: 0 };
  if (!cells.length) return found;
  const depth = cells[0].at.depth, side = squaresAcross(depth), byPlace = new Map(cells.map(c => [`${c.at.x},${c.at.y}`, c]));
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    const o = 4 * (py * w + px), x = (px + 0.5 - ox) / k, y = (py + 0.5 - oy) / k;
    if (x < 0 || y < 0 || x >= MAP_SQUARES || y >= MAP_SQUARES) { if (isMagenta(shot, o)) found.magentaOutside++; continue; }
    found.pixelsInside++;
    if (isMagenta(shot, o)) found.magentaInside++;
    const c = byPlace.get(`${Math.floor(x / side)},${Math.floor(y / side)}`);
    if (!c) { found.colourMost = 255; continue; }
    const level = levelAt(field, c, x / side - c.at.x, y / side - c.at.y), below = Math.min(Math.max(c.top - level, 0), PLATE_CHAIN - 1), near = Math.min(Math.floor(below), PLATE_CHAIN - 2), share = below - near;
    const depthOf = (i: number) => c.chain[i].at!.depth, at = (i: number) => { const d = depthOf(i), n = squaresAcross(d); return bilinear(d, (x / n) * PLATE_PX, (y / n) * PLATE_PX); };
    const fine = at(near), coarse = share > 0 ? at(near + 1) : fine, fineDepth = depthOf(near);
    let most = 0;
    for (let ch = 0; ch < 3; ch++) most = Math.max(most, Math.abs(shot[o + ch] - (fine[ch] + share * (coarse[ch] - fine[ch]))));
    found.colourMost = Math.max(found.colourMost, most);
    // (The plates of both sources and the cells' own meet here.)
    if (Math.min(toEdge(x, side, k), toEdge(y, side, k), toEdge(x, squaresAcross(fineDepth), k), toEdge(y, squaresAcross(fineDepth), k)) <= BORDER_PX) {
      found.borderPixels++; found.borderMost = Math.max(found.borderMost, most);
    }
    // The trees' depth: the bytes of the texel of the plate of the chain nearest the level that the pixel lies in.
    const nearest = Math.min(Math.floor(below + 0.5), PLATE_CHAIN - 1), treeDepth = depthOf(nearest), tn = squaresAcross(treeDepth);
    const tx = (x / tn) * PLATE_PX, ty = (y / tn) * PLATE_PX, want = depthAt(treeDepth, Math.floor(tx), Math.floor(ty));
    found.depthPixels++;
    if (want.some((b, ch) => b !== trees[o + ch])) {
      const edge = (v: number) => Math.min(v - Math.floor(v), Math.ceil(v) - v) < EDGE_TEXEL;
      if (edge(tx) || edge(ty) || Math.abs(below - Math.floor(below) - 0.5) < EDGE_LEVEL) found.depthAmbiguous++; else found.depthMismatch++;
    }
  }
  return found;
}

/** A line that says what `f` found. */
export function say(name: string, f: Found): string {
  const share = (n: number, of: number) => `${n}/${of}`;
  return `${name}: magenta in the map ${share(f.magentaInside, f.pixelsInside)} (outside it ${f.magentaOutside}); colour off the world's by at most ${f.colourMost.toFixed(2)}, on borders ${f.borderMost.toFixed(2)} (${f.borderPixels} px); `
    + `trees' bytes wrong ${share(f.depthMismatch, f.depthPixels)} (${f.depthAmbiguous} more on a texel's edge)`;
}
