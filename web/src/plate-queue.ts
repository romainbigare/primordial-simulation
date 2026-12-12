// Which plates to draw next, in what order, and how much of one to draw in a job. Pure: no GPU, no DOM.
import { keyOf, squaresOf } from './ground-types';
import { type Camera } from './gesture';
import { type Cell, type Screen, activeOf, cellRect, cellsInView, choose, plateInView, screenAt } from './plate-choice';
import { type Grid, type PlateAt, PLATE_SIDE, ancestorAt, levelsAt, parentOf, squaresOfPlate } from './plate-grid';

/** Why a plate is wanted, in the order of the queue. */
export type Why = 'cover' | 'view' | 'ahead' | 'ring' | 'asset';
/** A plate wanted, whether it is held already (the caller keeps it: shows it as used) and whether the ground it reads is ready
 * (if not, the caller asks for that ground, in this order). */
export interface Want { at: PlateAt; why: Why; held: boolean; ready: boolean }
/** How the camera moves: css px a second along each axis, and octaves of zoom a second. */
export interface Motion2 { vx: number; vy: number; zoom: number }

/** How far ahead of the camera, ms, plates are wanted at its present velocity: a fling's reach in a frame or two of drawing. */
export const AHEAD_MS = 500;
/** The camera's path to `AHEAD_MS` is looked at this many times, so the plates it sweeps are wanted, not the end alone. */
const AHEAD_STEPS = 4;
/** The most css px the ring reaches past the view at a coarse depth: past it a pan is a plate of that depth more, and the
 * coarse plates hold the screen already. */
const RING_MOST_PX = 200;
/** A cell whose source is this many levels softer than asked is covered before the view is filled: one level softer is
 * what the mix of levels shows well, a coarser one is seen as a blur. */
const COVER_SOFT_LEAST = 2;

/** A screen as it will be after `ms` of `m`, about its middle. */
function after(g: Grid, sc: Screen, m: Motion2, ms: number): Screen {
  const t = ms / 1000, k = 2 ** (m.zoom * t), cx = sc.w / 2, cy = sc.h / 2, cam: Camera = sc.cam;
  const into = (x: number, mid: number, v: number) => mid + (x - mid) * k + v * t;
  return screenAt(g, sc, { s: cam.s * k, ox: into(cam.ox, cx, m.vx), oy: into(cam.oy, cy, m.vy) }, sc.w, sc.h);
}

/** A screen as wide as `sc` and `by` css px more on every side. */
function screenGrownBy(g: Grid, sc: Screen, by: number): Screen { return screenAt(g, sc, { ...sc.cam, ox: sc.cam.ox + by, oy: sc.cam.oy + by }, sc.w + 2 * by, sc.h + 2 * by); }

/** The plates wanted, in the order to draw them, the held ones among them, the first `room` (a plate drawn past the room
 * gives up one wanted as much, over and over): first those a cell of the screen is two or more levels too soft
 * without (one level better than its best source, nearest the middle first); then the plates in view at the depth shown
 * and, in a mix, the coarser; then those the camera reaches within `AHEAD_MS`; then a plate round the view at each depth
 * from the coarsest to the one shown; then, of the plates `stale`, those in view, then the rest. `has`: whether a
 * plate is resident (one of `stale`, whose assets are gone, is wanted though resident: it is drawn again); `ready`: whether the ground it reads is. */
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
  for (let depth = g.meta.depths[0]; depth <= lv.fine; depth++) {
    nearest(cellsInView(g, screenGrownBy(g, sc, Math.min(squaresOf(g.meta, g.map, depth) * sc.cam.s, RING_MOST_PX)), depth)).forEach(at => add(at, 'ring'));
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

/** The plates that give the cells too soft a source one level more, nearest the middle first. */
function coverWants(g: Grid, sc: Screen, has: (p: PlateAt) => boolean, middle: { x: number; y: number }): PlateAt[] {
  const soft = choose(g, sc, p => (has(p) ? 0 : null)).filter(cell => activeOf(cell).soft >= COVER_SOFT_LEAST);
  const centre = (cell: Cell) => { const [x0, y0, x1, y1] = cellRect(g, sc, cell); return Math.hypot((x0 + x1) / 2 - middle.x, (y0 + y1) / 2 - middle.y); };
  return soft.sort((a, b) => centre(a) - centre(b)).map(cell => {
    const asked = cell.mix < 0.5 ? cell.at : parentOf(cell.at), have = asked.depth - activeOf(cell).soft;
    return ancestorAt(cell.at, Math.max(have + 1, g.meta.depths[0]));
  });
}

/** The cost of a megapixel before any job has landed, ms (a mid-range phone). */
const MS_PER_MP_FIRST = 4;
/** A frame, ms: the clock the jobs are counted in. */
const CARD_FRAME_MS = 1000 / 60;
/** The frames a job may take: one while the view moves (the next frame is composed behind it), two at rest. */
const FRAMES_MOVING = 1, FRAMES_AT_REST = 2;
/** A job that landed in time is followed by one this much larger; one that did not by one this much smaller. */
const GROW = 1.25, SHRINK = 0.5;
/** The fewest rows of a plate a job draws, so a slow card still moves: a job is never smaller. */
const ROWS_LEAST = 8;
/** The most plates a job draws. */
const PLATES_MOST = 256;
/** The weight of the last job in the cost of a megapixel at a depth. */
const COST_RECENT = 0.5;

/** The key of the size kept for a depth, moving or at rest. */
const sizeKey = (depth: number, moving: boolean): number => depth * 2 + (moving ? 1 : 0);

/** How many pixels of plates one job draws, learned from when jobs land (no timer: only the frame a fence was seen at).
 * Kept for each depth and for each of moving and at rest; the cost of a megapixel at each depth is kept for the estimate of a
 * screen's time. */
export class PlateBudget {
  private readonly size = new Map<number, number>();
  private readonly cost = new Map<number, number>();
  private lastSize = new Map<boolean, number>();
  private asked = { px: 0, moving: false };
  private job: { px: number; depth: number; frame: number; moving: boolean; wide: boolean } | null = null;

  /** Pixels of the next job at `depth`, `moving` or at rest. */
  slicePx(depth: number, moving: boolean): number {
    const floor = ROWS_LEAST * PLATE_SIDE, frames = moving ? FRAMES_MOVING : FRAMES_AT_REST;
    const first = (frames * CARD_FRAME_MS * 1e6) / (this.cost.get(depth) ?? MS_PER_MP_FIRST);
    const px = Math.min(Math.max(this.size.get(sizeKey(depth, moving)) ?? this.lastSize.get(moving) ?? first, floor), PLATES_MOST * PLATE_SIDE ** 2);
    this.asked = { px, moving };
    return px;
  }

  /** A job of `px` pixels (no more than the last slice asked for, and within a row of it where plates were wanted enough) at `depth` was sent at `frame`. */
  sent(px: number, depth: number, frame: number): void { this.job = { px, depth, frame, moving: this.asked.moving, wide: px + PLATE_SIDE > this.asked.px }; }

  /** The job sent last has landed, seen at `frame`: the next of its depth grows if it came within the frames it may take,
   * and shrinks if not. */
  landed(frame: number): void {
    const job = this.job;
    if (!job) return;
    this.job = null;
    const took = Math.max(frame - job.frame, 1), within = took <= (job.moving ? FRAMES_MOVING : FRAMES_AT_REST);
    // (A job smaller than the slice, for want of plates, shows nothing of how big a job may be when it lands in time.)
    const key = sizeKey(job.depth, job.moving), next = Math.max(within ? (job.wide ? job.px * GROW : this.asked.px) : job.px * SHRINK, ROWS_LEAST * PLATE_SIDE);
    this.size.set(key, next);
    this.lastSize.set(job.moving, next);
    const ms = Math.max(took - 0.5, 0.5) * CARD_FRAME_MS * (1e6 / job.px), before = this.cost.get(job.depth);
    this.cost.set(job.depth, before === undefined ? ms : before + COST_RECENT * (ms - before));
  }

  /** The cost of a megapixel of plates at each depth measured, ms: [depth, ms]. */
  msPerMp(): [number, number][] { return [...this.cost]; }

  /** Milliseconds `px` pixels at `depth` are thought to take. */
  screenMs(depth: number, px: number): number { return ((this.cost.get(depth) ?? MS_PER_MP_FIRST) * px) / 1e6; }
}
