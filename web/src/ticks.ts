// The one timer of everything the map shows that moves with the real time while the world and the view stand still: the
// water's light (map.ts `beat`) and the flames (map.ts `fireTime`). Each says how often it beats and when it is wanted;
// the page is seen for all of them or for none; nothing beats where nothing is wanted.

/** One animation: how many times a second it beats, whether it is wanted now (the page is seen: `Ticks` asks that), and
 * what it does at a beat. */
export interface Tick { fps(): number; wants(): boolean; run(): void }

export class Ticks {
  /** When each animation beat last (performance.now, ms), and the timer of the next beat of any. */
  private last = new Map<Tick, number>();
  private timer = 0;

  constructor(private ticks: Tick[]) {}

  /** Look again at what is wanted and set the timer to the soonest beat: called whenever what is drawn, seen or in view
   * changes. A beat of an animation that has not beat for a whole step runs at once. */
  arm(): void {
    clearTimeout(this.timer);
    if (document.hidden) return;
    const now = performance.now();
    let wait = Infinity;
    for (const t of this.ticks) {
      if (!t.wants()) { this.last.delete(t); continue; }
      const next = (this.last.get(t) ?? now - 1000 / t.fps()) + 1000 / t.fps();
      wait = Math.min(wait, Math.max(next - now, 0));
    }
    if (Number.isFinite(wait)) this.timer = window.setTimeout(() => this.beat(), wait);
  }

  /** Run the animations whose step is over, then set the timer again. */
  private beat(): void {
    const now = performance.now();
    for (const t of this.ticks) {
      if (!t.wants()) continue;
      const step = 1000 / t.fps();
      if (now - (this.last.get(t) ?? -Infinity) < step * BEAT_EARLY) continue;
      this.last.set(t, now);
      t.run();
    }
    this.arm();
  }
}

/** An animation beats when at least this share of its step is over (the timer fires a little before the step is). */
const BEAT_EARLY = 0.9;
