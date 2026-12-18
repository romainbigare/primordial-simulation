// How much work one GPU job holds: every job the map sends that has a size to choose (a plate's marks decided and its rows, the light of moving water, detail layers, the animals' sprites)
// is sized by one rule, in the unit of its work (pixels drawn, bytes sent; a cell of a plate's marks decided counts as the pixels it costs, `cellPx`). A job holds what its target time allows at a fixed cost
// for a unit of its work, times the share of that the card has shown it can do: a job that ran over its target halves the share,
// and each job in time brings it back toward the whole.
import { PLATE_SIDE } from './plate-grid';

/** What a job's work is counted in. */
export type Work = 'plate' | 'beat' | 'ground' | 'detail' | 'animals';

/** The target time of a job while the view moves fast, ms: a quarter of a frame, so the frame composed behind it is late by little and a touch is answered within a frame. */
const TARGET_MOVING_MS = 4;
/** The target time of a job at rest, ms: more than half a frame, since nothing moves to be late; a larger job costs fewer fences and uploads. */
const TARGET_REST_MS = 10;
/** The ms a unit of each work is thought to cost on a phone: 100 ms a megapixel of plates drawn or lit (the plate jobs of the phone's logs hold 50 000 to 130 000 pixels in 10 ms), 0.5 ms for a thousand cells of marks decided (both passes: the pixels a cell counts for, `cellPx`) and 4 ms a megabyte sent. A ground tile is an indivisible job. */
const COST_MS: Record<Work | 'decide', number> = { plate: 1e-4, decide: 5e-4, beat: 1e-4, ground: 4e-6, detail: 4e-6, animals: 4e-6 };
/** The smallest job of each work, in its unit: 8 rows of a plate, one plate lit (pixels) and 64 KiB (bytes), so a slow card still moves. */
const FLOOR: Record<Work, number> = { plate: 8 * PLATE_SIDE, beat: PLATE_SIDE ** 2, ground: 0, detail: 65536, animals: 65536 };
/** A job that took more than this many targets is an overrun: the share of the card's cost that the next jobs of its work hold is halved. */
const OVERRUN = 2;
/** The least share a work holds to: a card that overruns at the floor does not make the estimate of a screenful of plates unbounded. */
const SHARE_LEAST = 1 / 64;
/** Each job of a work that is not an overrun brings its share back by this much, up to the whole. */
const RECOVER = 1.25;
/** The period of a frame before any was seen, ms. */
const FRAME_FIRST_MS = 1000 / 60;

/** A job sent: its work, what it holds, its target time (ms), and the ms the page's thread took to make it (set once it is sent). */
export interface Sent { work: Work; units: number; target: number; thread: number }

export class JobBudget {
  /** The share of the estimated cost each work holds to (1: the card does what is thought; less after an overrun). */
  private readonly share = new Map<Work, number>();
  private period = FRAME_FIRST_MS;
  private lastFrame = 0;

  /** A frame of the page begins at `now`, ms: the gap since the last is the period of a frame (a fence is looked at once a frame, so a job's fence takes one more than the card did). */
  frame(now: number): void {
    if (this.lastFrame > 0 && now > this.lastFrame) this.period = now - this.lastFrame;
    this.lastFrame = now;
  }

  /** The time a job or a step of the page's thread may take, ms: the target at rest, less the way to the target while the view moves that the camera's speed has gone, `pace` (0 at rest to 1: camera-motion.ts `pace`; the one source of the targets). */
  targetMs(pace: number): number { return TARGET_REST_MS - (TARGET_REST_MS - TARGET_MOVING_MS) * pace; }

  /** The units the next job of `work` holds at most at `pace`: its target time at the estimated cost and the share held, and at least the floor. */
  units(work: Work, pace: number): number {
    return Math.max(this.targetMs(pace) * this.shareOf(work) / COST_MS[work], FLOOR[work]);
  }

  private shareOf(work: Work): number { return this.share.get(work) ?? 1; }

  /** A job of `units` was sent. */
  sent(work: Work, units: number, pace: number): Sent { return { work, units, target: this.targetMs(pace), thread: 0 }; }

  /** The job `s` was seen landed, its fence `fenceMs` after its sending: its time is the card's (the fence's less a frame's period) or the page thread's where that was longer. A job over `OVERRUN` targets halves the share its work holds, one in time raises it. */
  landed(s: Sent, fenceMs: number): void {
    const took = Math.max(fenceMs - this.period, s.thread), share = this.shareOf(s.work);
    this.share.set(s.work, took > OVERRUN * s.target ? Math.max(share / 2, SHARE_LEAST) : Math.min(share * RECOVER, 1));
  }

  /** The pixels of a plate's job that a cell of its marks decided costs: the one cost table's ratio, so a job holds the decision of a plate and its rows within one target. */
  cellPx(): number { return COST_MS.decide / COST_MS.plate; }

  /** Milliseconds a megapixel of plates is thought to take. */
  msPerMp(): number { return (COST_MS.plate * 1e6) / this.shareOf('plate'); }

  /** Milliseconds `px` pixels of plates are thought to take. */
  screenMs(px: number): number { return (COST_MS.plate * px) / this.shareOf('plate'); }
}

/** The items of `items` a job of `limit` units holds, the one lit longest ago first (`age`: when it was last drawn, smaller is older), each taking `each` units; the first always, so a job is never empty. */
export function oldestWithin<T>(items: T[], age: (item: T) => number, each: number, limit: number): T[] {
  return [...items].sort((a, b) => age(a) - age(b)).slice(0, Math.max(1, Math.floor(limit / each)));
}
