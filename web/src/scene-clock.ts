// The scene clock: the time of what an event does after the player's hand (a fire's front and cooling, a wave's run, a flood's
// course). It runs `speed` scene seconds a real second, the speed of the gear (gear-law.ts `SCENE_SPEEDS`). It is the real
// clock bent: its anchors are set anew whenever the speed changes and whenever the page is hidden or seen, so it never goes
// back, never jumps, stands still while the page is hidden, and gives every reader at one moment the one time.

export class SceneClock {
  private anchorReal = 0;
  private anchorScene = 0;
  private speed = 1;
  /** When the page was hidden (real ms; null: it is seen). */
  private hiddenAt: number | null = null;

  /** `real`: the page's clock, ms (performance.now); `hidden`: whether the page is hidden now. */
  constructor(private real: () => number, hidden: () => boolean = () => false) {
    this.anchorReal = real();
    this.hiddenAt = hidden() ? this.anchorReal : null;
  }

  /** The scene time now, ms. */
  ms(): number { return this.at(this.real()); }

  /** The scene time at the real time `now` (ms): where it stands then at the speed now (a hidden page stands still). */
  private at(now: number): number {
    return this.anchorScene + (Math.max((this.hiddenAt ?? now) - this.anchorReal, 0)) * this.speed;
  }

  /** The scene time that real time `real` (ms) will have, if the speed holds: the time a stroke set for a later moment stands at. */
  of(real: number): number { return this.at(this.real()) + (real - this.real()) * this.speed; }

  /** The speed now, scene seconds a real second. */
  get rate(): number { return this.speed; }

  /** Run at `speed` from now on: the time so far is kept. */
  setSpeed(speed: number): void {
    if (speed === this.speed) return;
    this.reanchor();
    this.speed = speed;
  }

  /** The page is hidden (true) or seen (false) at this moment: the clock stands still while it is hidden. */
  hide(on: boolean): void {
    if (on === (this.hiddenAt !== null)) return;
    const now = this.real();
    if (on) { this.reanchor(); this.hiddenAt = now; } else { this.hiddenAt = null; this.anchorReal = now; }
  }

  private reanchor(): void {
    const now = this.real();
    this.anchorScene = this.at(now);
    this.anchorReal = this.hiddenAt ?? now;
  }
}

/** The page's scene clock. */
export const scene = new SceneClock(() => performance.now(), () => document.hidden);
document.addEventListener('visibilitychange', () => scene.hide(document.hidden));
