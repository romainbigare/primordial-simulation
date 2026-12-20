// The world's hold: the reasons the page makes the world's worker stand still (worker.ts `hold`), so that the player paints on
// the world they see and a flood runs its course before the months go on. The world holds while any reason stands.

/** Why the world holds: a stroke of a tool runs (from its first message to its settling), a flood's course runs (till the
 * world shows it laid), the picture tool holds it, or a reference world awaits the player. */
export type HoldReason = 'stroke' | 'course' | 'look' | 'arrival';

/** A hold older than this with no finger down is let go by the guard, s. */
export const HOLD_MOST_S = 60;
/** A blend under way when a hold begins is brought to its end in this time, ms. */
export const HOLD_BLEND_MS = 800;

export class WorldHold {
  /** The reasons standing, each with the time it began (ms). */
  private reasons = new Map<HoldReason, number>();
  /** Told when the world begins to hold (true) or is let go (false). */
  changed: (on: boolean) => void = () => {};

  /** Whether the world holds. */
  has(): boolean { return this.reasons.size > 0; }

  /** Whether `reason` stands. */
  hasReason(reason: HoldReason): boolean { return this.reasons.has(reason); }

  /** The reasons standing, in the order they began ('' where none). */
  why(): string { return [...this.reasons.keys()].join(' '); }

  /** `reason` begins at `now` (ms); the world holds from the first. */
  add(reason: HoldReason, now: number): void {
    if (this.reasons.has(reason)) return;
    const was = this.has();
    this.reasons.set(reason, now);
    if (!was) this.changed(true);
  }

  /** `reason` ends; the world is let go once none stands. */
  drop(reason: HoldReason): void {
    if (this.reasons.delete(reason) && !this.has()) this.changed(false);
  }

  /** The reasons of a world's work end at once (a new world), told to nobody; the picture tool's stands. */
  clear(): void { for (const why of [...this.reasons.keys()]) if (why !== 'look') this.reasons.delete(why); }

  /** Whether the guard lets go at `now` (ms): a reason of a stroke or a course older than `HOLD_MOST_S` with no finger down
   * (the picture tool's and arrival holds stand until released). The page lays the course and settles the stroke first, then drops them. */
  stale(now: number, fingerDown: boolean): boolean {
    if (fingerDown) return false;
    return [...this.reasons].some(([why, since]) => why !== 'look' && why !== 'arrival' && now - since > HOLD_MOST_S * 1000);
  }

  /** The guard lets go: the stale reasons begin anew at `now` (ms) while the page settles, so it does not fire again. */
  restamp(now: number): void { for (const why of this.reasons.keys()) if (why !== 'look' && why !== 'arrival') this.reasons.set(why, now); }
}
