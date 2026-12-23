// The one budget of what the effects may cost. How short of time the card is shows in when the frames' fences land
// (map-jobs.ts); while an effect plays and frames land late, the plates give way first (job-budget.ts), then the effects,
// in this order: the soft picture grows coarser, the clouds are marched in fewer steps, the embers go out. Each comes
// back slowly. No event is dropped, and no effect keeps a measure of its own.
import { SOFT_SIDE_PX } from './layout';

/** The soft picture's side is this many times wider at its coarsest. */
const SOFT_COARSEST = 1.5;
/** How much shorter one late frame finds the card: four of them lower the next thing whole. */
const SHORT_STEP = 0.25;
/** The time of frames in time that gives one thing back whole, ms. */
const RECOVER_MS = 5000;
/** The things there are to lower. */
const THINGS = 3;

export class FrameBudget {
  /** 0 (nothing lowered) to `THINGS`: each whole one is a thing lowered whole, in order. */
  private short = 0;
  private at = 0;

  /** A frame was seen landed at `now`: `late` for its limit; `plates`, with more plates in it than the least (which the
   * plates answer for); `playing`, with an effect playing. */
  landed(late: boolean, plates: boolean, playing: boolean, now: number): void {
    if (!late) this.short = Math.max(0, this.short - (now - this.at) / RECOVER_MS);
    else if (playing && !plates) this.short = Math.min(THINGS, this.short + SHORT_STEP);
    this.at = now;
  }

  /** How much of thing `k` (0 the first lowered) is left, 1 whole to 0. */
  private left(k: number): number { return 1 - Math.min(Math.max(this.short - k, 0), 1); }

  /** The screen's pixels a side of one of the soft picture's. */
  get softPx(): number { return Math.round(SOFT_SIDE_PX * (1 + (SOFT_COARSEST - 1) * (1 - this.left(0)))); }
  /** The clouds' march: 1 its full steps to 0 its fewest. */
  get march(): number { return this.left(1); }
  /** The embers' share, 0..1. */
  get embers(): number { return this.left(2); }
}
