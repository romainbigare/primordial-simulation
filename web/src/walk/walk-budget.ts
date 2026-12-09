// The time a frame may spend on planning (walk-group.ts `settle`): a bout's plan is up to some twenty path searches, and a square that comes
// into view holds hundreds of groups, so a frame plans as many as its share allows and the rest wait for the frames after. A plan is a
// function of its bout and the ground alone, so when it is made changes nothing of where a body stands.

/** A frame is taken to be over, and a new one to begin, when this many ms have passed since it began (no caller marks the frames). */
const FRAME_MS = 16;

/** The ms of work one frame may take. */
export class Budget {
  private frameAt = -Infinity;
  private spent = 0;

  /** `ms` ms a frame (Infinity: no limit). */
  constructor(public ms: number) {}

  /** Whether work may begin now: the frame's time is not spent. */
  open(): boolean {
    const now = performance.now();
    if (now - this.frameAt >= FRAME_MS) { this.frameAt = now; this.spent = 0; }
    return this.spent < this.ms;
  }

  /** `work`, its time charged to the frame. */
  charge<T>(work: () => T): T {
    const from = performance.now();
    try { return work(); } finally { this.spent += performance.now() - from; }
  }
}
