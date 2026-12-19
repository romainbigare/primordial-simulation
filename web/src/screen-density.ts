// The map is planned at full detail. Only the number of fragments of the submitted picture changes.
// Late screens can include other GPU work, so require sustained pressure and recover more slowly.
import { RENDER_FRAME_MS } from './job-budget';

/** Maximum device pixels per CSS pixel, from normal rendering down to 39% of a 2x screen's pixels. */
const SCREEN_LIMITS = [Infinity, 1.5, 1.25];
/** Lower resolution after four net misses of a 30 Hz deadline. Recover after one second at 60 Hz. */
const MISSES_TO_LOWER = 4, TIMELY_TO_RAISE = 60;

export class ScreenDensity {
  private tier = 0;
  private misses = 0;
  private timely = 0;

  /** Called once at the landing of an actual screen, never on an idle timer or a support-only job. */
  landed(ms: number): void {
    const late = ms > 2 * RENDER_FRAME_MS;
    this.misses = Math.max(0, this.misses + (late ? 1 : -1));
    this.timely = ms <= 1.25 * RENDER_FRAME_MS ? this.timely + 1 : 0;
    if (this.misses >= MISSES_TO_LOWER) {
      this.tier = Math.min(this.tier + 1, SCREEN_LIMITS.length - 1);
      this.misses = 0;
    } else if (this.timely >= TIMELY_TO_RAISE) {
      this.tier = Math.max(0, this.tier - 1);
      this.timely = 0;
    }
  }

  dpr(full: number): number { return Math.min(full, SCREEN_LIMITS[this.tier]); }

  /** A stationary picture is shown at full resolution even if no further animation is due. */
  reset(): void { this.tier = this.misses = this.timely = 0; }
}
