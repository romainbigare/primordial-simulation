// The storm of the Flood tool (god-tools.ts): while the brush is held, a storm cell builds over it (a towering cloud, heavy
// rain, lightning and thunder), and the core lays its deluge on the ground under the brush (the paints of a tool with a
// rate, god.ts). Let go, the rain stops first, then the cloud comes apart and drifts away downwind over a few seconds, and
// the flood the rain made shows under it (the Flood look's). This holds the cell, one `cell` event held open while the
// brush is down, and its bolts, one `bolt` event each; how far the cell has grown, how hard it rains and how far it has
// come apart are read from the event and the time (`cellOf`). Every draw is from the stroke's seed (seed.ts).
import { unit, seedOf } from './seed';
import type { Point } from './stroke';
import { stopS, type ToolEvent, type ToolEvents } from './tool-events';

/** What the storm asks of god mode: where the brush is (squares; null: nowhere), its radius and a square's side (m); and
 * the part of the map in view (squares: west, north, east, south; null: not drawn yet). */
export interface StormHooks {
  where(): Point | null; radiusM(): number; squareM(): number;
  view(): [number, number, number, number] | null;
}

/** The cloud grows over this many s of the hold (from none to its full height), and the rain falls hardest from `RAIN_S`
 * on, `RAIN_FROM_S` after it began. */
const GROW_S = 3.4, RAIN_FROM_S = 1.1, RAIN_S = 4.0;
/** A hold shorter than this is held this long (a tap shows a storm that builds and passes). */
const LEAST_HOLD_S = 3.0;
/** Let go: the rain thins out over `RAIN_END_S`, the cloud comes apart from `DECAY_FROM_S` over `DECAY_S` and thins out
 * over `THIN_S` after that; the storm is over `OVER_S` after it was let go. */
const RAIN_END_S = 3.2, DECAY_FROM_S = 1.2, DECAY_S = 8.0, THIN_FROM_S = 5.0, THIN_S = 4.5;
/** The storm is over this long after the brush was let go, s. */
export const STORM_OVER_S = 9.8;
/** The storm's cell follows the brush, its middle closing this share of the way each second it is held. */
const FOLLOW_PER_S = 1.6;
/** The cell drifts downwind after it was let go by this share of its radius for each m/s of the wind each second. */
const DRIFT_RADII_PER_M_S = 0.03;
/** The wind over the cell, m/s east and south. */
export const STORM_WIND_M_S: [number, number] = [5, 1.5];
/** The gust: its strength is a noise of the time with this period, s. */
export const GUST_S = 3.2;
/** A bolt begins every this many s on average once the cloud has grown past `BOLTS_FROM_GROW` (drawn from an exponential,
 * shorter the harder it rains), but no sooner than the least; this share of them reach the ground, the rest stay in the
 * cloud. The first comes this long after the storm began, s. */
const BOLT_EVERY_S = 1.3, BOLT_LEAST_S = 0.45, BOLTS_FROM_GROW = 0.45, TO_GROUND = 0.62, FIRST_BOLT_S = 1.6;
/** A bolt shows this long, s. */
export const BOLT_S = 0.5;
/** A bolt strikes within this share of the cell's radius of its middle (in the view, where the view is narrower); it
 * leaves the cloud this many of the brush's radii off its strike, this many up (the cloud's base). */
export const STRIKE_RADII = 0.7, LEAVES_RADII = 0.5, LEAVES_Z = 1.1;
/** Tries to draw a strike in the view where the view is narrower than the cell, and the share of strikes drawn there. */
const STRIKE_TRIES = 24, STRIKE_IN_VIEW = 0.7;
/** The streams of a storm's draws: the cell's own number, the gap before a bolt, and the angle a bolt leaves the cloud at. */
const CELL_STREAM = 0x5a1, BOLT_GAP_STREAM = 0x6a9;
export const BOLT_ANGLE_STREAM = 0x4b7;

/** 0 at `a` and before, 1 at `b` and after, smooth between. */
export function stormEase(a: number, b: number, x: number): number {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
}

/** How far storm cell `e` has come at `nowS`: its growth, the rain, how far it has come apart, how far it has thinned, its
 * gust and the way it drifted, m east and south. */
export function cellOf(e: ToolEvent, nowS: number): { grow: number; rain: number; decay: number; thin: number; gust: number; drift: [number, number] } {
  const end = e.endS ?? Infinity, hold = Math.min(nowS, end) - e.t0S, gone = nowS > end ? nowS - end : 0;
  const rain = stormEase(RAIN_FROM_S, RAIN_S, hold) * (1 - stormEase(0, RAIN_END_S, gone));
  const wobble = 0.62 * Math.sin(((nowS * 2 * Math.PI) / GUST_S) * 2.1 + (e.seed & 1023) * 5.7) + 0.38 * Math.sin(((nowS * 2 * Math.PI) / GUST_S) * 5.3 + (e.seed & 1023) * 1.3);
  const drift = gone * DRIFT_RADII_PER_M_S * e.size;
  return {
    grow: stormEase(0, GROW_S, hold), rain, decay: stormEase(DECAY_FROM_S, DECAY_S, gone), thin: stormEase(THIN_FROM_S, THIN_FROM_S + THIN_S, gone) * 0.9,
    gust: 0.5 + 0.5 * wobble, drift: [STORM_WIND_M_S[0] * drift, STORM_WIND_M_S[1] * drift],
  };
}

export class Storm {
  /** The cell's event (null: none), the stroke it is of, its seed, the bolts begun, and the time its next bolt begins (s). */
  private cell: { id: number; e: ToolEvent } | null = null;
  private held = false;
  private stroke = 0;
  private seed = 0;
  private began = 0;
  private bolts = 0;
  private next = 0;
  private last = 0;

  constructor(private hooks: StormHooks, private events: ToolEvents) {}

  /** The brush of stroke `stroke` (seed `seed`) is held at `nowS`: a storm begins to build over it. */
  begin(stroke: number, seed: number, nowS: number): void {
    this.held = true; this.stroke = stroke; this.seed = seed; this.began = nowS; this.last = nowS;
    this.next = nowS + FIRST_BOLT_S; this.bolts = 0; this.cell = null;
  }

  /** The brush is let go at `nowS`: the rain stops and the cloud comes apart, after a hold of at least `LEAST_HOLD_S`. */
  release(nowS: number): void {
    if (!this.held) return;
    this.held = false;
    if (this.cell) this.events.end(this.cell.id, Math.max(nowS, this.began + LEAST_HOLD_S));
  }

  /** Nothing of the storm stays in it (a new world, god mode closed): its events are cleared by their owner. */
  clear(): void { this.held = false; this.cell = null; }

  /** A moment of the storm at `nowS` (s): the cell follows the brush while held, and a bolt begins when due. */
  tick(nowS: number): void {
    const brush = this.hooks.where();
    if (this.held && brush) {
      if (!this.cell) {
        const e: ToolEvent = { kind: 'cell', stroke: this.stroke, at: [brush[0], brush[1]], t0S: this.began, lifeS: STORM_OVER_S, size: this.hooks.radiusM(), seed: seedOf(this.seed, CELL_STREAM), a: 0, b: 0, endS: Infinity };
        this.cell = { id: this.events.add(e), e };
      } else {
        const k = 1 - Math.exp(-FOLLOW_PER_S * (nowS - this.last));
        this.cell.e.at = [this.cell.e.at[0] + k * (brush[0] - this.cell.e.at[0]), this.cell.e.at[1] + k * (brush[1] - this.cell.e.at[1])];
      }
    }
    this.last = nowS;
    const cell = this.cell?.e;
    if (!cell) return;
    cell.size = this.hooks.radiusM();
    const s = cellOf(cell, nowS);
    if (nowS < stopS(cell) && nowS >= this.next && s.grow > BOLTS_FROM_GROW && s.rain > 0.15 && s.decay < 0.5) {
      this.strike(nowS, cell);
      this.next = nowS + Math.max(BOLT_LEAST_S, -Math.log(1 - unit(seedOf(this.seed, this.bolts), BOLT_GAP_STREAM)) * BOLT_EVERY_S * (1.5 - s.rain * 0.7));
    }
    if (!this.held && nowS >= stopS(cell)) this.cell = null;
  }

  /** A bolt begins at `nowS`: where it strikes (within `STRIKE_RADII` of the cell's radius of its middle, mostly in view). */
  private strike(nowS: number, cell: ToolEvent): void {
    const draw = seedOf(this.seed, this.bolts++);
    let n = 0;
    const r = (): number => unit(draw, n++);
    const sq = this.hooks.squareM(), reach = (STRIKE_RADII * cell.size) / sq, s = cellOf(cell, nowS);
    const mid: Point = [cell.at[0] + s.drift[0] / sq, cell.at[1] + s.drift[1] / sq];
    const cloud = r() > TO_GROUND;
    const inCell = (): Point => { const d = reach * Math.sqrt(r()), a = r() * 2 * Math.PI; return [mid[0] + d * Math.cos(a), mid[1] + d * Math.sin(a)]; };
    const v = this.hooks.view();
    let to = inCell();
    if (v && r() < STRIKE_IN_VIEW) {
      for (let k = 0; k < STRIKE_TRIES; k++) {
        const p: Point = [v[0] + r() * (v[2] - v[0]), v[1] + r() * (v[3] - v[1])];
        if (Math.hypot(p[0] - mid[0], p[1] - mid[1]) <= reach) { to = p; break; }
      }
    }
    const far = (Math.hypot(to[0] - mid[0], to[1] - mid[1]) * sq) / Math.max(cell.size, 1);
    this.events.add({ kind: 'bolt', stroke: this.stroke, at: to, t0S: nowS, lifeS: BOLT_S, size: cell.size, seed: draw, a: far, b: cloud ? 1 : 0 });
  }
}
