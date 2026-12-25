// The time a frame may spend on the walk's work: the ways home of scenes (walk-return.ts), new scenes (walk-chases.ts), the plans of
// groups (walk-group.ts `settle`: a bout's plan is up to some twenty path searches, and a square that comes into view holds hundreds
// of groups) and the places of the dead a tool made (source-slain.ts). Each takes what the frame has left, in the order the walk
// source asks (walk-source.ts `frame`), and the rest wait for the frames after. What is made is a function of the clock and the
// ground alone, so when it is made changes nothing of where a body stands.

/** A frame is taken to be over, and a new one to begin, when this many ms have passed since it began (no caller marks the frames). */
const FRAME_MS = 16;
/** The ms of work a frame may take: as a rule, and while a stroke of a tool is under way (the stroke's own work fills the frame). */
const PLAN_MS = 8, STROKE_PLAN_MS = 2;

/** The ms of work a frame may take for a search the player pressed a button for (walk-seek.ts), over the walk's own: the player waits
 * for its answer, and it lasts a few frames. */
export const SEEK_MS = 32;

/** The ms of work one frame may take, while a stroke is under way or not. */
export const planShare = (stroke: boolean): number => (stroke ? STROKE_PLAN_MS : PLAN_MS);

/** The ms of work one frame may take. */
export class Budget {
  private frameAt = -Infinity;
  private spent = 0;

  /** `ms()` ms a frame (Infinity: no limit). */
  constructor(private readonly ms: () => number) {}

  /** Whether work may begin now: the frame's time is not spent. */
  open(): boolean {
    const now = performance.now();
    if (now - this.frameAt >= FRAME_MS) { this.frameAt = now; this.spent = 0; }
    return this.spent < this.ms();
  }

  /** `work`, its time charged to the frame. */
  charge<T>(work: () => T): T {
    const from = performance.now();
    try { return work(); } finally { this.spent += performance.now() - from; }
  }
}
