// Which plates to draw next, in what order, and how much of one to draw in a job. Pure: no GPU, no DOM.
import { keyOf } from './ground-types';
import { type Camera } from './gesture';
import { type Cell, type Screen, activeOf, cellRect, cellsInView, choose, plateInView, reach, screenAt, RING_OCTAVES } from './plate-choice';
import { type Grid, type PlateAt, ancestorAt, groundUnder, levelsAt, parentOf, squaresOfPlate } from './plate-grid';

/** Why a plate is wanted, in the order of the queue. */
export type Why = 'cover' | 'reach' | 'asset';
/** A plate wanted, whether it is held already (the caller keeps it) and whether the ground it reads is ready
 * (if not, the caller asks for that ground, in this order). */
export interface Want { at: PlateAt; why: Why; held: boolean; ready: boolean }

/** A cell whose source is this many levels softer than asked is covered before the view is filled: one level softer is
 * what the mix of levels shows well, a coarser one is seen as a blur. */
const COVER_SOFT_LEAST = 2;
/** The screen `octaves` larger about its middle. */
export function grownScreen(g: Grid, sc: Screen, octaves: number): Screen {
  const k = 2 ** octaves, cam: Camera = sc.cam;
  return screenAt(g, sc, { ...cam, ox: cam.ox + ((k - 1) * sc.w) / 2, oy: cam.oy + ((k - 1) * sc.h) / 2 }, sc.w * k, sc.h * k);
}

/** The plates a zoom out shows from: each depth under the screen grown by the octaves of the zoom out that shows its plates one level soft (`reach`), and at the least by `RING_OCTAVES`. */
function reachable(g: Grid, sc: Screen, fine: number): PlateAt[] {
  const out: PlateAt[] = [];
  for (let depth = g.meta.depths[0]; depth <= fine; depth++) out.push(...cellsInView(g, grownScreen(g, sc, Math.max(fine - depth - 1, RING_OCTAVES)), depth));
  return out;
}

/** The plates wanted, in the order to draw them, the held ones among them, the first `room`: first those a cell of the screen is two or more levels too soft
 * without (their parent, or the root where a cell has no source, nearest the middle first); then the plates of least reach (`reach`: the screen's,
 * the coarser depths a zoom out shows, a ring for a pan), nearest the middle first; then, of the plates `stale`, those in view, then the rest.
 * `has`: whether a plate is resident (one of `stale`, is wanted though resident: it is drawn again); `ready`: whether the ground it reads is. */
export function wants(g: Grid, sc: Screen, has: (p: PlateAt) => boolean, ready: (p: PlateAt) => boolean, stale: PlateAt[], room: number): Want[] {
  const out: Want[] = [], seen = new Set<number>(), middle = { x: sc.w / 2, y: sc.h / 2 }, gone = new Set(stale.map(at => keyOf(at.depth, at.x, at.y)));
  const add = (at: PlateAt, why: Why) => {
    const key = keyOf(at.depth, at.x, at.y), held = has(at) && !gone.has(key);
    if (seen.has(key) || out.length >= room) return;
    seen.add(key);
    out.push({ at, why, held, ready: held || ready(at) });
  };
  const lv = levelsAt(g, sc.cam.s * sc.dpr);
  coverWants(g, sc, has, middle).forEach(at => add(at, 'cover'));
  reachable(g, sc, lv.fine).map(at => ({ at, far: reach(g, sc, at), near: distance(g, sc, at) })).sort((a, b) => a.far - b.far || a.near - b.near).forEach(w => add(w.at, 'reach'));
  [...stale.filter(at => plateInView(g, sc, at)), ...stale.filter(at => !plateInView(g, sc, at))].forEach(at => add(at, 'asset'));
  return out;
}

/** Whether a plan made for the screen `was.sc` is old for the screen `sc`: the camera or the size changed. */
export function planOld(was: { sc: Screen } | null, sc: Screen): boolean {
  if (!was) return true;
  const a = was.sc;
  return a.cam.s !== sc.cam.s || a.cam.ox !== sc.cam.ox || a.cam.oy !== sc.cam.oy || a.w !== sc.w || a.h !== sc.h || a.dpr !== sc.dpr;
}

/** What `queueFor` reads of the store: `kept`: whether a plate is resident of the version shown; `fresh`: of the version pending (aside, or kept and not behind it); `ready`; `stale`: the plates of the
 * version shown a change of the ground made stale, `room`; `mirror`: the places the version pending is to hold (null: none is pending). */
export interface QueueInputs { kept: (p: PlateAt) => boolean; fresh: (p: PlateAt) => boolean; ready: (p: PlateAt) => boolean; stale: PlateAt[]; room: number; mirror: PlateAt[] | null }
/** A plate of the queue: wanted, and whether it is drawn aside (of the version pending) or in place (of the version shown). */
export interface Queued { want: Want; aside: boolean }

/** The plates to draw, in the order: those of the version shown (`wants`), and among them, by the same number, those of the version pending (its mirror: the places the screen reads). A plate of the version shown comes
 * before a plate of the version pending of the same reach, and the cover and the stale before every plate of the version pending, so the view is never starved by a month waiting; a plate of the version pending
 * is drawn aside whether the view moves or rests. The held plates are named, so the caller keeps them. */
export function queueFor(g: Grid, sc: Screen, a: QueueInputs): Queued[] {
  const own = wants(g, sc, a.kept, a.ready, a.stale, a.room), out: Queued[] = [];
  if (!a.mirror) return own.map(want => ({ want, aside: false }));
  const rank = (at: PlateAt) => ({ at, far: reach(g, sc, at), near: distance(g, sc, at) });
  const next = a.mirror.map(rank).sort((x, y) => x.far - y.far || x.near - y.near).map(({ at, far }) => {
    const held = a.fresh(at);
    return { far, queued: { want: { at, why: 'reach' as Why, held, ready: held || a.ready(at) }, aside: true } };
  });
  let i = 0;
  for (const want of own) {
    const far = want.why === 'cover' ? -Infinity : want.why === 'asset' ? Infinity : reach(g, sc, want.at);
    while (i < next.length && next[i].far < far) out.push(next[i++].queued);
    out.push({ want, aside: false });
  }
  while (i < next.length) out.push(next[i++].queued);
  return out;
}

/** The tiles of the ground to ask for, in the order of need, the reach's order again: those under the cells of the screen (the live layer reads them), then those the plates of `queue`
 * read (`under`: their own and those the tiles of the trees they read are decided over), in its order, then those the view needs one level each way: at the next coarser depth under the screen grown one octave (what a zoom out of an octave shows) and at the next finer depth
 * under the screen shrunk one octave (what a zoom in of an octave shows), each as many tiles as the view's own: last, so that they take the worker's idle time only, and are made before the zoom comes to that depth. */
export function groundWanted(g: Grid, sc: Screen, queue: { at: PlateAt }[], under: (w: { at: PlateAt }) => PlateAt[]): PlateAt[] {
  const keys: PlateAt[] = [], seen = new Set<number>(), fine = levelsAt(g, sc.cam.s * sc.dpr).fine;
  const add = (t: PlateAt) => { const key = keyOf(t.depth, t.x, t.y); if (!seen.has(key)) { seen.add(key); keys.push(t); } };
  for (const at of cellsInView(g, sc, fine)) groundUnder(g, at, 0).forEach(add);
  for (const w of queue) under(w).forEach(add);
  for (const [octaves, depth] of [[1, fine - 1], [-1, fine + 1]]) {
    if (depth >= g.meta.depths[0] && depth <= g.top) for (const at of cellsInView(g, grownScreen(g, sc, octaves), depth)) groundUnder(g, at, 0).forEach(add);
  }
  return keys;
}

/** How far the middle of plate `at` lies from the middle of the screen, in squares (round the seam of a globe, the near way). */
function distance(g: Grid, sc: Screen, at: PlateAt): number {
  const [x0, y0, x1, y1] = squaresOfPlate(g, at), s = sc.cam.s, mid = (sc.w / 2 - sc.copies[0]) / s - (x0 + x1) / 2;
  const dx = sc.wrap ? Math.min(...[-1, 0, 1].map(k => Math.abs(mid + k * g.map.w))) : Math.abs(mid);
  return Math.hypot(dx, (sc.h / 2 - sc.cam.oy) / s - (y0 + y1) / 2);
}

/** The plates that cover the cells too soft a source: for a cell with a source, its parent (one level softer than asked is what
 * the mix of levels shows well); for a cell with none, the root, which holds the screen at once. Nearest the middle first. */
function coverWants(g: Grid, sc: Screen, has: (p: PlateAt) => boolean, middle: { x: number; y: number }): PlateAt[] {
  const soft = choose(g, sc, p => (has(p) ? 0 : null)).filter(cell => activeOf(cell).soft >= COVER_SOFT_LEAST);
  const centre = (cell: Cell) => { const [x0, y0, x1, y1] = cellRect(g, sc, cell); return Math.hypot((x0 + x1) / 2 - middle.x, (y0 + y1) / 2 - middle.y); };
  return soft.sort((a, b) => centre(a) - centre(b)).map(cell => {
    const none = cell.at.depth - activeOf(cell).soft < g.meta.depths[0];
    return none ? ancestorAt(cell.at, g.meta.depths[0]) : parentOf(cell.at);
  });
}

/** The plate in hand (being drawn over several jobs) kept while it is wanted and can be drawn: its version alive and the plate in the
 * queue `wanted`, not held and its ground ready. A plate that is no more is let go (null), so that the plates the view wants now are
 * drawn: no plate in hand holds the sender shut. */
export function inHand<T extends { at: PlateAt; version: number }>(hand: T | null, wanted: (Want & { version: number })[], alive: number[]): T | null {
  if (!hand || !alive.includes(hand.version)) return null;
  const same = (w: Want & { version: number }) => w.version === hand.version && w.at.depth === hand.at.depth && w.at.x === hand.at.x && w.at.y === hand.at.y;
  return wanted.some(w => same(w) && !w.held && w.ready) ? hand : null;
}
