// How the world's worker keeps its gear (gear-law.ts): at real time it steps the months the clock owes it, at a share of
// the device's most it steps and then rests, so that it is busy that share of the time.
import type { Pacing } from './gear-law';

/** Longest time a tick steps before it lets messages in, ms. */
export const TICK_MS = 50;
/** The most the clock owes at once, in seconds of its months (and never less than one month). */
const OWED_MOST_S = 2;

/** How long the worker rests after a tick that was busy for `busyMs`, ms, to be busy `share` of the time (0..1]. */
export function restAfter(busyMs: number, share: number): number {
  return share >= 1 ? 0 : (busyMs * (1 - share)) / Math.max(share, 1e-9);
}

export class Pacer {
  private pacing: Pacing = { rate: 0, share: null };
  /** The months owed at the least rate, fractions included, and the time they were last brought up to, ms. */
  private due = 0;
  private at = 0;

  /** Pace the world as `p` from `now` (ms). */
  set(p: Pacing, now: number): void { this.pacing = p; this.at = now; }

  /** No month is owed from `now` (ms). */
  restart(now: number): void { this.due = 0; this.at = now; }

  /** A tick begins at `now` (ms): the months the least rate owes since the last are added. */
  begin(now: number): void {
    const rate = this.pacing.rate;
    this.due = Math.min(this.due + ((now - this.at) / 1000) * rate, Math.max(rate * OWED_MOST_S, 1));
    this.at = now;
  }

  /** Whether a tick that made `made` months in `spentMs` steps another: at real time while a month is owed, at a share
   * always its first and then while the tick's time lasts. */
  more(made: number, spentMs: number): boolean {
    return this.pacing.share === null ? spentMs < TICK_MS && this.due - made >= 1 : made === 0 || spentMs < TICK_MS;
  }

  /** The tick made `made` months and was busy `busyMs`: how long to wait before the next, ms. At real time `gapMs`; at a share
   * the rest that keeps the share, none while a month is owed at the least rate (no gear is slower than gear 0). */
  after(made: number, busyMs: number, gapMs: number): number {
    this.due = Math.max(0, this.due - made);
    const share = this.pacing.share;
    if (share === null) return gapMs;
    return this.due >= 1 ? 0 : restAfter(busyMs, share);
  }
}
