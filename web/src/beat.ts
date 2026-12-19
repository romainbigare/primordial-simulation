// Water moves on the screen clock. A plate only owns a static flow field.
import { WaterPace } from './pace';

export class Beat {
  readonly pace = new WaterPace();
  /** Visible water plates, accounting for both sides of a fade. */
  readonly visible = new Set<number>();
  clear(): void { this.visible.clear(); }
}
