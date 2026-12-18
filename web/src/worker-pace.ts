// How the world's worker keeps its gear (gear-law.ts): at real time a month begins when the clock owes one, at the fast gear
// a month begins as soon as the last ended, and the worker never rests.
import type { Pacing } from './gear-law';

/** The most the clock owes at once, in seconds of its months (and never less than one month). */
const OWED_MOST_S = 2;

export class Pacer {
  private pacing: Pacing = { rate: 0, fast: false };
  /** The months owed at the least rate, fractions included, and the time they were last brought up to, ms. */
  private due = 0;
  private at = 0;

  /** Pace the world as `p` from `now` (ms). */
  set(p: Pacing, now: number): void { this.pacing = p; this.at = now; }

  /** No month is owed from `now` (ms). */
  restart(now: number): void { this.due = 0; this.at = now; }

  /** How long from `now` (ms) till a month is owed, ms: 0 when one is (fast, always), Infinity when none ever comes. */
  dueIn(now: number): number {
    const rate = this.pacing.rate;
    this.due = Math.min(this.due + ((now - this.at) / 1000) * rate, Math.max(rate * OWED_MOST_S, 1));
    this.at = now;
    if (this.pacing.fast || this.due >= 1) return 0;
    return rate > 0 ? ((1 - this.due) / rate) * 1000 : Infinity;
  }

  /** A month the clock owed ended. */
  ended(): void { this.due = Math.max(0, this.due - 1); }
}
