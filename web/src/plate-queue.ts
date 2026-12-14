// Which plates to draw next, in what order, and how much of one to draw in a job. Pure: no GPU, no DOM.
import { keyOf } from './ground-types';
import { type Screen, cellsInView, plateInView } from './plate-choice';
import { type Grid, type PlateAt, groundUnder, levelsAt } from './plate-grid';
import { compareKeys, grownScreen, rankKeyOf, wantedPlates } from './plate-rank';

/** Why a plate is wanted, in the order of the queue. */
export type Why = 'rank' | 'asset';
/** A plate wanted, whether it is held already (the caller keeps it) and whether the ground it reads is ready
 * (if not, the caller asks for that ground, in this order). */
export interface Want { at: PlateAt; why: Why; held: boolean; ready: boolean }

/** The plates `plates` in the order of their rank (plate-rank.ts), a plate with none (not wanted) last, `held` naming the plates resident. */
function inRankOrder(g: Grid, sc: Screen, held: (p: PlateAt) => boolean, plates: PlateAt[]): PlateAt[] {
  const key = rankKeyOf(g, sc, held);
  return plates.map(at => ({ at, key: key(at) })).sort((a, b) => (a.key && b.key ? compareKeys(a.key, b.key) : +!a.key - +!b.key)).map(w => w.at);
}

/** The plates wanted, in the order to draw them, the held ones among them, the first `room`: the plates of the screen the camera is going to in the order of their rank (plate-rank.ts); then, of the plates `stale`, those in view, then the rest.
 * `has`: whether a plate is resident (one of `stale`, is wanted though resident: it is drawn again); `ready`: whether the ground it reads is. */
export function wants(g: Grid, sc: Screen, has: (p: PlateAt) => boolean, ready: (p: PlateAt) => boolean, stale: PlateAt[], room: number): Want[] {
  const out: Want[] = [], seen = new Set<number>(), gone = new Set(stale.map(at => keyOf(at.depth, at.x, at.y)));
  const add = (at: PlateAt, why: Why) => {
    const key = keyOf(at.depth, at.x, at.y), held = has(at) && !gone.has(key);
    if (seen.has(key) || out.length >= room) return;
    seen.add(key);
    out.push({ at, why, held, ready: held || ready(at) });
  };
  inRankOrder(g, sc, has, wantedPlates(g, sc)).forEach(at => add(at, 'rank'));
  [...stale.filter(at => plateInView(g, sc, at)), ...stale.filter(at => !plateInView(g, sc, at))].forEach(at => add(at, 'asset'));
  return out;
}

/** Whether a plan made for the screen `was.sc` is old for the screen `sc`: the camera, where it is going or the size changed. */
export function planOld(was: { sc: Screen } | null, sc: Screen): boolean {
  if (!was) return true;
  const a = was.sc;
  return a.cam.s !== sc.cam.s || a.cam.ox !== sc.cam.ox || a.cam.oy !== sc.cam.oy || a.then.s !== sc.then.s || a.then.ox !== sc.then.ox || a.then.oy !== sc.then.oy || a.w !== sc.w || a.h !== sc.h || a.dpr !== sc.dpr;
}

/** What `queueFor` reads of the store: `kept`: whether a plate is resident of the version shown; `fresh`: of the version pending (aside, or kept and not behind it); `ready`; `stale`: the plates of the
 * version shown a change of the ground made stale (not read where a version is pending: its plates are drawn again as it is); `room`; `mirror`: the places the version pending is to hold (null: none is pending). */
export interface QueueInputs { kept: (p: PlateAt) => boolean; fresh: (p: PlateAt) => boolean; ready: (p: PlateAt) => boolean; stale: PlateAt[]; room: number; mirror: PlateAt[] | null }
/** A plate of the queue: wanted, and whether it is drawn aside (of the version pending) or in place (of the version shown). */
export interface Queued { want: Want; aside: boolean }

/** The plates to draw, in the order: plates are drawn only of the newest version. With none pending, the plates of the version shown (`wants`), drawn in place. With one pending, only its plates, drawn aside: first its mirror (the
 * places the screen shown reads, in the order of rank), which lets it show; then what the screen is to be, as `wants` orders it. The version shown draws nothing new, not even the places that come into view (they
 * show its coarser plates until the pending one is shown), so no plate is ranked against a plate of the other version. The held plates are named, so the caller keeps them. */
export function queueFor(g: Grid, sc: Screen, a: QueueInputs): Queued[] {
  if (!a.mirror) return wants(g, sc, a.kept, a.ready, a.stale, a.room).map(want => ({ want, aside: false }));
  const first = inRankOrder(g, sc, a.fresh, a.mirror).map((at): Want => {
    const held = a.fresh(at);
    return { at, why: 'rank', held, ready: held || a.ready(at) };
  });
  const named = new Set(first.map(w => keyOf(w.at.depth, w.at.x, w.at.y)));
  const rest = wants(g, sc, a.fresh, a.ready, [], a.room).filter(w => !named.has(keyOf(w.at.depth, w.at.x, w.at.y)));
  return [...first, ...rest].map(want => ({ want, aside: true }));
}

/** The tiles of the ground to ask for, in the order of need, the rank's order again: those under the cells of the screen (the live layer reads them), then those the plates of `queue`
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

/** The plate in hand (being drawn over several jobs) kept while it is wanted and can be drawn: its version alive and the plate in the
 * queue `wanted`, not held and its ground ready. A plate that is no more is let go (null), so that the plates the view wants now are
 * drawn: no plate in hand holds the sender shut. */
export function inHand<T extends { at: PlateAt; version: number }>(hand: T | null, wanted: (Want & { version: number })[], alive: number[]): T | null {
  if (!hand || !alive.includes(hand.version)) return null;
  const same = (w: Want & { version: number }) => w.version === hand.version && w.at.depth === hand.at.depth && w.at.x === hand.at.x && w.at.y === hand.at.y;
  return wanted.some(w => same(w) && !w.held && w.ready) ? hand : null;
}
