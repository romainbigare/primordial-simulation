// The finger of Flick as it moves (blow.ts): the hand's points, as the browser saw them, made into straight legs that follow the
// whole way it went. A leg is handed over the moment it is known, so what it does to the world happens while the finger moves: a
// leg ends where the way bends off it, and at a frame of the page once the finger went far enough from its beginning. The hand's
// speed over the leg says how far it throws. Places are m from the map's corner, times ms.
import { offLeg } from './path';
import type { Point } from './stroke';

/** A leg of the finger's way: where and when it began and ended, its way (a unit vector, east and south) and the finger's speed, m a second. */
export interface Leg { from: Point; to: Point; t0: number; t1: number; way: Point; speed: number }

/** A leg ends where the finger went farther off it than this, m, or than this many px of the screen (no eye sees less). */
const BEND_M = 0.25, BEND_PX = 1;
/** At a frame a leg ends once it is this long, m, and has lasted this long, ms, or once it is `LEG_FAR_M` long: the finger's own radius hides
 * so short a way ahead, and a fast finger waits for nothing. */
const LEG_LEAST_M = 1.75, LEG_MS = 50, LEG_FAR_M = 25;
/** The finger's speed is that of its last this many ms, and is measured over this many at least. */
const SPEED_MS = 100, SPEED_LEAST_MS = 16;

/** The hand's speed on the ground carries its throw for this long, s: a throw is this times the speed, m a second (the hand acts in the world, so the same swipe at any zoom is a different throw). */
export const HAND_CARRY_S = 0.2;
/** The least and the most a finger throws, m (from a flick of the wrist to a swing of the arm). */
export const THROW_LEAST_M = 20, THROW_MOST_M = 400;

/** How far a finger that moves `mPerS` m a second on the ground throws, m: `HAND_CARRY_S` times the speed, from `THROW_LEAST_M` to `THROW_MOST_M`. */
export function throwOf(mPerS: number): number {
  return Math.min(Math.max(HAND_CARRY_S * mPerS, THROW_LEAST_M), THROW_MOST_M);
}

/** A point of the hand: where, and when. */
interface Beat { at: Point; ms: number }

const farOf = (a: Point, b: Point): number => Math.hypot(b[0] - a[0], b[1] - a[1]);

export class Finger {
  /** Where the leg under way began, the hand's points since, and its last ones, for its speed. */
  private from: Beat;
  private since: Beat[] = [];
  private last: Beat[];

  /** The finger comes down at `at` at `ms`. */
  constructor(at: Point, ms: number) { this.from = { at, ms }; this.last = [this.from]; }

  /** The finger is at `at` at `ms`, a px of the screen being `mPerPx` m: the leg that ended where it bent off, if one did. */
  move(at: Point, ms: number, mPerPx: number): Leg | null {
    const was = this.last[this.last.length - 1], beat = { at, ms: Math.max(ms, was.ms) };
    if (at[0] === was.at[0] && at[1] === was.at[1]) return null;
    const most = Math.max(BEND_M, BEND_PX * mPerPx);
    const leg = this.since.some(b => offLeg(b.at, this.from.at, at) > most) ? this.cut() : null;
    this.since.push(beat);
    this.last.push(beat);
    while (this.last.length > 2 && beat.ms - this.last[1].ms >= SPEED_MS) this.last.shift();
    return leg;
  }

  /** A frame of the page while the finger is down: the leg that went far enough, if one did. */
  frame(): Leg | null {
    const end = this.since[this.since.length - 1];
    if (!end) return null;
    const far = farOf(this.from.at, end.at);
    return far >= LEG_FAR_M || (far >= LEG_LEAST_M && end.ms - this.from.ms >= LEG_MS) ? this.cut() : null;
  }

  /** The finger is lifted: what it went since the last leg. */
  lift(): Leg | null { return this.cut(); }

  /** The leg to the finger's last point; the next begins there. */
  private cut(): Leg | null {
    const from = this.from, to = this.since[this.since.length - 1];
    if (!to) return null;
    this.from = to;
    this.since = [];
    const far = farOf(from.at, to.at);
    if (far === 0) return null;
    return { from: from.at, to: to.at, t0: from.ms, t1: to.ms, way: [(to.at[0] - from.at[0]) / far, (to.at[1] - from.at[1]) / far], speed: this.speed() };
  }

  /** The finger's speed over its last points, m a second. */
  private speed(): number {
    let far = 0;
    for (let i = 1; i < this.last.length; i++) far += farOf(this.last[i - 1].at, this.last[i].at);
    return (1000 * far) / Math.max(this.last[this.last.length - 1].ms - this.last[0].ms, SPEED_LEAST_MS);
  }
}
