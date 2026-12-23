// How much the frame's one batch holds (map-jobs.ts, map-frame.ts). The card says it, by when a batch is seen to land: `room`
// is the plate pixels a batch may hold, and needs no price of a pixel. How long a batch may take, and the least it holds,
// follow how urgent its plates are: AWAITED ones are what the player waits for (a version the hand made, a screen that lacks
// plates); the rest (a season, an event, plates ahead of the view) nobody waits for, and the frames come first. The page's thread, whose copies and steps are timed
// exactly, has a time target instead (`targetMs`).
import { PLATE_SIDE } from './plate-grid';

/** One display frame at 60 Hz, ms. */
export const RENDER_FRAME_MS = 1000 / 60;
/** The time a step of the page's thread may take while the view moves fast and at rest, ms: a quarter of a frame, and more than half of one, since at rest nothing moves to be late. */
const TARGET_MOVING_MS = 4, TARGET_REST_MS = 10;
/** The time a batch may take to be seen landed while the view moves fast and at rest, ms. A fence is looked at once a frame, so landing times are steps of a frame: each limit lies half way between two steps, one frame while the view moves and two at rest. */
const LANDING_MOVING_MS = 1.5 * RENDER_FRAME_MS, LANDING_REST_MS = 2.5 * RENDER_FRAME_MS;
/** The time a batch of awaited plates may take while the view rests, ms: six frames, so the card gives them most of its time for the few batches they take. */
const LANDING_AWAITED_MS = 6.5 * RENDER_FRAME_MS;
/** What `room` is multiplied by when a batch at least half full landed in time, and when one landed late. */
const ROOM_GROW = 1.25, ROOM_SHRINK = 0.7;
/** The plate pixels a batch holds at least (a quarter of a plate's rows: about 10 ms at 600 ms a megapixel, short beside a frame), at least where its plates
 * are awaited, which it also holds at the start (two plates: below that a batch's fixed cost takes much of an awaited plate's wait), and at most. */
export const ROOM_LEAST = 64 * PLATE_SIDE, ROOM_AWAITED = 2 * PLATE_SIDE ** 2, ROOM_MOST = 8 * PLATE_SIDE ** 2;
/** The ms a pixel of plates is thought to take before a batch has landed. */
const START_MS_PER_PX = 1e-4;
/** Weight of the latest landed batch in the measured rate. */
const RATE_WEIGHT = 0.125;
/** The longest a batch counts in the rate, ms: a longer wait is a stalled or hidden page, not the card's rate. */
const RATE_MOST_MS = 100;

export class JobBudget {
  /** The plate pixels the card has shown it takes in a batch's time. */
  room = ROOM_AWAITED;
  /** The smoothed time and pixels of the landed batches, whose ratio is the card's rate. */
  private ms = ROOM_AWAITED * START_MS_PER_PX;
  private px = ROOM_AWAITED;

  /** The ms a step of the page's thread may take, by the camera's speed `pace` (0 at rest to 1: map-camera.ts `pace`). */
  targetMs(pace: number): number { return TARGET_REST_MS - (TARGET_REST_MS - TARGET_MOVING_MS) * pace; }

  /** The least a batch may hold, its plates `awaited` or not. */
  least(awaited: boolean): number { return awaited ? ROOM_AWAITED : ROOM_LEAST; }

  /** The plate pixels the next batch may hold, its plates `awaited` or not. */
  holds(awaited: boolean): number { return Math.max(this.room, this.least(awaited)); }

  /** The ms a batch sent at `pace`, its plates `awaited` or not, may take to be seen landed. */
  landingMs(pace: number, awaited: boolean): number {
    const rest = awaited ? LANDING_AWAITED_MS : LANDING_REST_MS;
    return rest - (rest - LANDING_MOVING_MS) * pace;
  }

  /** A batch of `px` plate pixels was seen landed `ms` after the frame that sent it, `allowed` ms being its limit and `thread` the ms the page's thread took to make it. Whether it was late. A batch with no plates says nothing of them, nor does a late one that the page's thread took most of. */
  landed(px: number, ms: number, allowed: number, thread: number): boolean {
    const late = ms > allowed;
    if (px <= 0 || (late && thread > ms / 2)) return late;
    if (late) this.room = Math.max(ROOM_LEAST, this.room * ROOM_SHRINK);
    else if (px >= this.room / 2) this.room = Math.min(ROOM_MOST, this.room * ROOM_GROW);
    this.ms += RATE_WEIGHT * (Math.min(ms, RATE_MOST_MS) - this.ms);
    this.px += RATE_WEIGHT * (px - this.px);
    return late;
  }

  /** Milliseconds `px` pixels of plates take at the measured rate. */
  screenMs(px: number): number { return px * this.ms / this.px; }

  /** Milliseconds a megapixel of plates takes at the measured rate. */
  msPerMp(): number { return this.screenMs(1e6); }
}
