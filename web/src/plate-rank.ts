// The one rank of a plate: the order plates are drawn in (least first) and given up in (most first). The screen that matters is the one the camera is going to
// (`Screen.then`, camera-motion.ts): the places it sweeps are wanted, at the depths it will show, and nothing else is. A plate ranks by the levels the screen
// lacks at its place, the softest first, then by its depth, the coarser first, so each level is drawn over the whole of the place before the next; then by how
// far it lies from where the camera is going. Pure: no GPU, no DOM.
import { fastZoom } from './camera-motion';
import { type Screen, plateInView, screenAt, sourceOf, squaresInView } from './plate-choice';
import { type Grid, type PlateAt, type Squares, levelsAt, parentOf, squaresOfPlate } from './plate-grid';
import { PlateClipmap } from './plate-clipmap';

/** `RankKey.near` stays under this, so that the nearest of one depth ranks before the farthest of the one above it in a rank's number. */
const NEAR_MOST = 1 - 2 ** -30;

/** The screen `octaves` larger about its middle. */
export function grownScreen(g: Grid, sc: Screen, octaves: number): Screen {
  const k = 2 ** octaves, cam = sc.cam;
  return screenAt(g, sc, { ...cam, ox: cam.ox + ((k - 1) * sc.w) / 2, oy: cam.oy + ((k - 1) * sc.h) / 2 }, sc.w * k, sc.h * k);
}

/** The squares the camera `cam` shows of a screen `w` by `h`. */
function squaresShown(cam: Screen['cam'], w: number, h: number): Squares { return [-cam.ox / cam.s, -cam.oy / cam.s, (w - cam.ox) / cam.s, (h - cam.oy) / cam.s]; }

/** The screen the camera is going to (`Screen.then`). */
export function thenScreen(g: Grid, sc: Screen): Screen { return screenAt(g, sc, sc.then, sc.w, sc.h); }

/** The screen of the places the camera sweeps from where it is to where it is going: the smallest at the scale it is at that holds both. At rest, the screen. */
export function sweptScreen(g: Grid, sc: Screen): Screen {
  const a = squaresShown(sc.cam, sc.w, sc.h), b = squaresShown(sc.then, sc.w, sc.h), s = sc.cam.s;
  const x0 = Math.min(a[0], b[0]), y0 = Math.min(a[1], b[1]), x1 = Math.max(a[2], b[2]), y1 = Math.max(a[3], b[3]);
  return screenAt(g, sc, { s, ox: -x0 * s, oy: -y0 * s }, (x1 - x0) * s, (y1 - y0) * s);
}

/** The places that are wanted at a depth: the screen they lie under. */
interface Region { depth: number; at: Screen }

/** The places wanted, and at what depth. The camera's own: the depth it shows and its parent, over the places it sweeps; each coarser depth over those grown by the octaves of the zoom out that shows it one level soft (a
 * parent shows well); and each finer depth up to where the scale settles, over the screen it goes to. A fast zoom out passes through its levels and asks for none of them: only the depths coarser than its parent's, and the
 * level it settles at and its parent, over the screen it goes to. */
function regionsOf(g: Grid, sc: Screen): Region[] {
  const fine = levelsAt(g, sc.cam.s * sc.dpr).fine, settle = levelsAt(g, sc.then.s * sc.dpr).fine, fast = fastZoom(sc.cam, sc.then), out: Region[] = [];
  const zoomingIn = settle > fine;
  const swept = fast ? sc : sweptScreen(g, sc);
  for (let depth = g.meta.depths[0]; depth <= fine - (fast ? 2 : 0); depth++) out.push({ depth, at: grownScreen(g, swept, Math.max(fine - depth - 1, 0)) });
  if (fast) { for (const depth of [settle - 1, settle]) if (depth >= g.meta.depths[0]) out.push({ depth, at: thenScreen(g, sc) }); }
  else if (settle !== fine) {
    const destination = thenScreen(g, sc);
    for (let depth = zoomingIn ? fine + 1 : settle; depth <= settle; depth++) out.push({ depth, at: destination });
  }
  return out;
}

const clipmaps = new WeakMap<Grid, PlateClipmap>();

/** The world-keyed windows wanted by the camera. */
export function wantedPlates(g: Grid, sc: Screen): PlateAt[] {
  let clipmap = clipmaps.get(g);
  if (!clipmap) { clipmap = new PlateClipmap(); clipmaps.set(g, clipmap); }
  return clipmap.update(g, regionsOf(g, sc));
}

/** The depth the screen shows `p`'s place from where `p` is not drawn: the source (`sourceOf`) of its parent that `held` names (the depth before the first where none). */
function sourceDepth(g: Grid, p: PlateAt, held: (p: PlateAt) => boolean): number {
  const source = sourceOf(g, parentOf(p), q => (held(q) ? 0 : null));
  return source.at ? source.at.depth : g.meta.depths[0] - 1;
}

/** The rank of a plate: the levels the screen lacks at its place, how far it is from the first depth, and how far it lies from where the camera is going (below `NEAR_MOST`). */
export interface RankKey { lack: number; depth: number; near: number }

/** The order of ranks, least first: the more levels lacking, then the coarser depth, then the nearer. */
export function compareKeys(a: RankKey, b: RankKey): number { return b.lack - a.lack || a.depth - b.depth || a.near - b.near; }

/** The key of a plate (null: not wanted, the plate lies under no region of its depth, `wantedPlates`): the levels the screen lacks at its place (the depth asked less the depth of the source `held` gives there;
 * counted for the depth asked and its parent under the screen the camera shows, or goes to in a fast zoom; else none), its depth less the first, and `near`. */
export function rankKeyOf(g: Grid, sc: Screen, held: (p: PlateAt) => boolean): (p: PlateAt) => RankKey | null {
  const fast = fastZoom(sc.cam, sc.then), destination = fast || sc.then.s > sc.cam.s, asked = levelsAt(g, (destination ? sc.then : sc.cam).s * sc.dpr).fine, seen = destination ? thenScreen(g, sc) : sc, regions = regionsOf(g, sc), close = nearness(g, sc);
  return p => {
    if (!regions.some(r => r.depth === p.depth && plateInView(g, r.at, p))) return null;
    const lack = p.depth <= asked && plateInView(g, seen, p) ? Math.max(asked - sourceDepth(g, p, held), 0) : 0;
    return { lack, depth: p.depth - g.meta.depths[0], near: close(squaresOfPlate(g, p)) };
  };
}

/** The key as one number, for the slots that give up the plate of most rank: the order of the numbers is the order of the keys (`compareKeys`). The bounds are the grid's: a depth is below the number of its depths, the levels lacking
 * are at most that (the depth asked less the depth before the first); Infinity where the plate is not wanted. */
export function rankNumber(g: Grid, key: RankKey | null): number {
  if (!key) return Infinity;
  const depths = g.top - g.meta.depths[0] + 1;
  return (depths - key.lack) * depths + key.depth + key.near;
}

/** The rank of a plate as one number (`rankKeyOf`, `rankNumber`; Infinity: not wanted). */
export function rankOf(g: Grid, sc: Screen, held: (p: PlateAt) => boolean): (p: PlateAt) => number {
  const key = rankKeyOf(g, sc, held);
  return p => rankNumber(g, key(p));
}

/** The rank of a tile of the trees (the squares `at`), which the trees' own slots give up from the most: it has none beyond the places swept, else how far it lies from where the camera is going. */
export function squaresRank(g: Grid, sc: Screen, at: Squares): number {
  return squaresInView(g, sweptScreen(g, sc), at) ? nearness(g, sc)(at) : Infinity;
}

/** How far squares lie from where the camera is going, as a number from 0 (there) towards `NEAR_MOST` (far): the distance in half screens, `x / (1 + x)` (round the seam of a globe, the near way). */
function nearness(g: Grid, sc: Screen): (at: Squares) => number {
  const then = sc.then, cx = (sc.w / 2 - then.ox) / then.s, cy = (sc.h / 2 - then.oy) / then.s, half = Math.hypot(sc.w, sc.h) / (2 * sc.cam.s);
  return ([x0, y0, x1, y1]) => {
    let dx = (x0 + x1) / 2 - cx;
    if (sc.wrap) dx -= Math.round(dx / g.map.w) * g.map.w;
    const x = Math.hypot(dx, (y0 + y1) / 2 - cy) / half;
    return (NEAR_MOST * x) / (1 + x);
  };
}
