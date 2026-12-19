// Cloud quality follows the effects GPU's completed frames, with slower recovery than reduction.
import { RENDER_FRAME_MS } from './job-budget';

/** Consecutive timely frames needed to restore one quality tier. */
const RECOVERY_FRAMES = 60;

export class EffectsPace {
  private tier = 2;
  private timely = 0;
  get quality(): number { return this.tier / 2; }
  landed(age: number): void {
    if (age > 2 * RENDER_FRAME_MS) {
      this.tier = Math.max(0, this.tier - 1);
      this.timely = 0;
    } else if (++this.timely >= RECOVERY_FRAMES) {
      this.tier = Math.min(2, this.tier + 1);
      this.timely = 0;
    }
  }
}

/** Four active clouds can fill the entire low-resolution target several times. */
const CROWDED_CLOUDS = 4;

/** Cloud resolution share for overlapping landings. Timely frames retain full quality. */
export function cloudLoadShare(quality: number, clouds: number): number {
  if (clouds < CROWDED_CLOUDS || quality >= 1) return 1;
  return quality > 0 ? Math.SQRT1_2 : 0.5;
}
