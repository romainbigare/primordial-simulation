// Water moves on the screen clock. A plate only owns a static flow field.
import { DebugScreens } from './debug-screens';
import type { Fence } from './gpu';
import { WaterPace } from './pace';

export class Beat {
  readonly screens = new DebugScreens();
  readonly pace = new WaterPace();
  /** Visible water plates, accounting for both sides of a fade. */
  readonly visible = new Set<number>();
  /** CPU time in the composition that owns the pending screen fence. */
  composeMs: number | null = null;
  /** Time from the screen submission through placement of the batch's shared fence and flush. */
  submitMs: number | null = null;
  submitted(fence: Fence | null): void {
    this.submitMs = this.visible.size && fence ? fence.ms() : null;
  }
  clear(): void { this.visible.clear(); this.composeMs = this.submitMs = null; }
}
