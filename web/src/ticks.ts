// The animations of the map that beat in real time while the world and the view stand still: the water's light (map-jobs.ts
// `beatJob`) and the flames' frames. Each says how often it beats and when it is wanted; the map's one timer
// (`betweenSoon`, with the layer's moves and the refresh that waits for the view to rest) asks when the soonest is due and runs
// the ones whose step is over. Nothing beats where nothing is wanted.

/** One animation: how often it beats, whether it is wanted, and what it does. A deferral may postpone a beat. */
export interface Tick { fps(): number; wants(): boolean; defer?(now: number, last: number | undefined): number; run(): void }

export class Ticks {
  /** When each animation beat last (performance.now, ms). */
  private last = new Map<Tick, number>();

  constructor(private ticks: Tick[]) {}

  /** The ms until the soonest wanted animation beats (0: now; Infinity: none is wanted). An animation that has not beat
   * for a whole step beats at once. */
  wait(now: number): number {
    let wait = Infinity;
    for (const t of this.ticks) {
      if (!t.wants()) { this.last.delete(t); continue; }
      const step = 1000 / t.fps();
      const last = this.last.get(t);
      wait = Math.min(wait, Math.max((last ?? now - step) + step - now, t.defer?.(now, last) ?? 0, 0));
    }
    return wait;
  }

  /** Run the animations whose step is over. */
  run(now: number): void {
    for (const t of this.ticks) {
      if (!t.wants()) continue;
      const step = 1000 / t.fps();
      const last = this.last.get(t);
      if ((t.defer?.(now, last) ?? 0) > 0 || now - (last ?? -Infinity) < step * BEAT_EARLY) continue;
      this.last.set(t, now);
      t.run();
    }
  }
}

/** An animation beats when at least this share of its step is over (the timer fires a little before the step is). */
export const BEAT_EARLY = 0.9;
