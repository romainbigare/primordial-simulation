// Which plates to draw next, in what order, and how much of one to draw in a job. Pure: no GPU, no DOM.
import { keyOf } from './ground-types';
import { type Camera } from './gesture';
import { type Cell, type Screen, activeOf, cellRect, cellsInView, choose, plateInView, screenAt } from './plate-choice';
import { type Grid, type PlateAt, ancestorAt, levelsAt, parentOf, squaresOfPlate } from './plate-grid';

/** Why a plate is wanted, in the order of the queue. */
export type Why = 'cover' | 'view' | 'ahead' | 'asset';
/** A plate wanted, whether it is held already (the caller keeps it: shows it as used) and whether the ground it reads is ready
 * (if not, the caller asks for that ground, in this order). */
export interface Want { at: PlateAt; why: Why; held: boolean; ready: boolean }
/** How the camera moves: css px a second along each axis, and octaves of zoom a second. */
export interface Motion2 { vx: number; vy: number; zoom: number }

/** How far ahead of the camera, ms, plates are wanted at its present velocity: a fling's reach in a frame or two of drawing. */
export const AHEAD_MS = 500;
/** The camera's path to `AHEAD_MS` is looked at this many times, so the plates it sweeps are wanted, not the end alone. */
const AHEAD_STEPS = 4;
/** A cell whose source is this many levels softer than asked is covered before the view is filled: one level softer is
 * what the mix of levels shows well, a coarser one is seen as a blur. */
const COVER_SOFT_LEAST = 2;

/** A screen as it will be after `ms` of `m`, about its middle. */
function after(g: Grid, sc: Screen, m: Motion2, ms: number): Screen {
  const t = ms / 1000, k = 2 ** (m.zoom * t), cx = sc.w / 2, cy = sc.h / 2, cam: Camera = sc.cam;
  const into = (x: number, mid: number, v: number) => mid + (x - mid) * k + v * t;
  return screenAt(g, sc, { s: cam.s * k, ox: into(cam.ox, cx, m.vx), oy: into(cam.oy, cy, m.vy) }, sc.w, sc.h);
}

/** The plates wanted, in the order to draw them, the held ones among them, the first `room` (a plate drawn past the room
 * gives up one wanted as much, over and over): first those a cell of the screen is two or more levels too soft
 * without (their parent, or the root where a cell has no source, nearest the middle first); then the plates in view at the depth
 * shown and, in a mix, the coarser; then those the camera reaches within `AHEAD_MS`; then, of the plates `stale`, those in view,
 * then the rest. `has`: whether a
 * plate is resident (one of `stale`, is wanted though resident: it is drawn again); `ready`: whether the ground it reads is. */
export function wants(g: Grid, sc: Screen, m: Motion2, has: (p: PlateAt) => boolean, ready: (p: PlateAt) => boolean, stale: PlateAt[], room: number): Want[] {
  const out: Want[] = [], seen = new Set<number>(), middle = { x: sc.w / 2, y: sc.h / 2 }, gone = new Set(stale.map(at => keyOf(at.depth, at.x, at.y)));
  const add = (at: PlateAt, why: Why) => {
    const key = keyOf(at.depth, at.x, at.y), held = has(at) && !gone.has(key);
    if (seen.has(key) || out.length >= room) return;
    seen.add(key);
    out.push({ at, why, held, ready: held || ready(at) });
  };
  const nearest = (plates: PlateAt[]) => plates.map(at => ({ at, far: distance(g, sc, at) })).sort((a, b) => a.far - b.far).map(w => w.at);
  const lv = levelsAt(g, sc.cam.s * sc.dpr);
  coverWants(g, sc, has, middle).forEach(at => add(at, 'cover'));
  nearest(cellsInView(g, sc, lv.fine)).forEach(at => add(at, 'view'));
  if (lv.mix > 0) nearest(cellsInView(g, sc, lv.coarse)).forEach(at => add(at, 'view'));
  if (Math.abs(m.vx) + Math.abs(m.vy) + Math.abs(m.zoom) > 0) {
    for (let i = 1; i <= AHEAD_STEPS; i++) {
      const to = after(g, sc, m, (AHEAD_MS * i) / AHEAD_STEPS), ahead = levelsAt(g, to.cam.s * to.dpr);
      // (The depths on the way in a zoom in, each with the ground it needs, not the last alone; in a zoom out the plates of the end.)
      for (let depth = Math.min(lv.fine, ahead.fine); depth <= ahead.fine; depth++) nearest(cellsInView(g, to, depth)).forEach(at => add(at, 'ahead'));
      if (ahead.mix > 0) nearest(cellsInView(g, to, ahead.coarse)).forEach(at => add(at, 'ahead'));
    }
  }
  [...stale.filter(at => plateInView(g, sc, at)), ...stale.filter(at => !plateInView(g, sc, at))].forEach(at => add(at, 'asset'));
  return out;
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
