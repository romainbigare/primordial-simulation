// The ground's catch-up: what an event does to the ground over time (a burn's front, a flood's felled trees) shows in the plates at a pace
// of its own, not the clock's. The event tells the squares it swept (`swept`); the map asks for them (`tick`) no oftener than every
// `CATCHUP_MS`, nor oftener than twice the time the card takes to draw a screenful of plates, merged into one box, and begins a version
// of its own for them (map-clock.ts `keyframe`): the plates under them are drawn again at the version's time, the rest are carried over.
import { type Squares, joinSquares } from './plate-grid';

/** The least time between two catch-ups, ms (at most four a second). */
const CATCHUP_MS = 250;
/** How many screenfuls of plates the card draws between two catch-ups, at least. */
const CATCHUP_SCREENS = 2;

export interface GroundCatchup {
  /** The squares an event changed the ground on, since the last catch-up. */
  swept(rect: Squares): void;
  /** The squares to catch up now (`nowMs`: performance.now) where some were swept and the last catch-up is long enough ago for a card that draws a screenful of plates in `screenMs`; they are then given up. */
  tick(nowMs: number, screenMs: number): Squares | null;
}

export class Catchup implements GroundCatchup {
  private rect: Squares | null = null;
  private at = -Infinity;

  swept(rect: Squares): void { this.rect = joinSquares(this.rect, rect); }

  tick(nowMs: number, screenMs: number): Squares | null {
    if (!this.rect || this.wait(nowMs, screenMs) > 0) return null;
    const rect = this.rect;
    this.rect = null;
    this.at = nowMs;
    return rect;
  }

  /** How long till squares swept now are caught up, ms (Infinity: none were swept). */
  wait(nowMs: number, screenMs: number): number {
    return this.rect ? Math.max(this.at + Math.max(CATCHUP_MS, CATCHUP_SCREENS * screenMs) - nowMs, 0) : Infinity;
  }

  /** The squares swept are drawn by a version that draws every plate: none is to be caught up. */
  clear(): void { this.rect = null; }
}
