// How much the frame's one batch holds (map-jobs.ts, map-frame.ts). The card says it, by when a batch is seen to land: `room`
// is the plate pixels a batch may hold, and needs no price of a pixel. A batch may take what a screen with no plates takes
// on this card (`base`) and its plates' time on top; how much that is, and the least it holds, follow how urgent its
// plates are: AWAITED ones are what the player waits for (a screen that lacks plates); the rest
// (a season, an event, a mark or a trail drawn again, plates ahead of the view) nobody waits for, and the frames come first. While the camera moves over a screen at most
// one level soft, the frames come before awaited plates too (`framesFirst`). The page's thread, whose copies and steps are timed
// exactly, has a time target instead (`targetMs`).
import { PLATE_SIDE } from './plate-grid';

/** One display frame at 60 Hz, ms. */
export const RENDER_FRAME_MS = 1000 / 60;
/** The time a step of the page's thread may take while the view moves fast and at rest, ms: a quarter of a frame, and more than half of one, since at rest nothing moves to be late. */
const TARGET_MOVING_MS = 4, TARGET_REST_MS = 10;
/** The time a batch's plates may add to the screen's, ms, while the view moves fast and at rest: a quarter of a frame while it moves (about 4 ms), a frame and a half at rest.
 * A fence is looked at once a frame: where landing times are steps of a frame, each limit lies between two steps; where the page's thread waits in the submit they are not, and the moving limit is what the plates cost a frame. */
const PLATES_MOVING_MS = 0.25 * RENDER_FRAME_MS, PLATES_REST_MS = 1.5 * RENDER_FRAME_MS;
/** The same for awaited plates at rest, ms: five frames, so the card gives them most of its time for the few batches they take. */
const PLATES_AWAITED_MS = 5.5 * RENDER_FRAME_MS;
/** The time a frame is in time within while the view moves fast and at rest, ms, whatever this card's screen takes: a frame and a half, and two and a half, each between two steps of the display. */
const FRAME_MOVING_MS = 1.5 * RENDER_FRAME_MS, FRAME_REST_MS = 2.5 * RENDER_FRAME_MS;
/** The time a screen with no plates is taken to take before one has landed, ms. */
const BASE_START_MS = RENDER_FRAME_MS;
/** What `room` is multiplied by when a batch at least half full landed in time, and when one landed late. */
const ROOM_GROW = 1.25, ROOM_SHRINK = 0.7;
/** The plate pixels a batch holds at least (a quarter of a plate's rows: about 10 ms at 600 ms a megapixel, short beside a frame), at least where its plates
 * are awaited and the camera rests, which it also holds at the start (two plates, about 80 ms at 600 ms a megapixel: under the awaited limit, and a batch's fixed cost of some ms is small beside it), and at most. */
export const ROOM_LEAST = 64 * PLATE_SIDE, ROOM_AWAITED = 2 * PLATE_SIDE ** 2, ROOM_MOST = 8 * PLATE_SIDE ** 2;
/** The ms a pixel of plates is thought to take before a batch has landed. */
const START_MS_PER_PX = 1e-4;
/** Weight of the latest landed batch in the measured rate. */
const RATE_WEIGHT = 0.125;
/** The longest a batch counts in the rate and in the screen's time, ms: a longer wait is a stalled or hidden page, not the card's rate. */
const RATE_MOST_MS = 100;

/** What a batch's plates may add to the screen's time, ms, at the camera's speed `pace`. */
function platesMs(pace: number, awaited: boolean): number {
  const rest = awaited ? PLATES_AWAITED_MS : PLATES_REST_MS;
  return rest - (rest - PLATES_MOVING_MS) * pace;
}

/** How far smooth motion comes before sharp plates when a batch is made, 0 to 1: the camera's `pace`, less by the share `far` of the screen more than one level soft (one level soft is fine while it moves);
 * none where the month is `overdue` (the version shown has waited past its longest wait: that month is waited for like a bare screen). */
export function framesFirst(pace: number, far: number, overdue: boolean): number { return overdue ? 0 : pace * (1 - far); }

export class JobBudget {
  /** The plate pixels the card has shown it takes in a batch's time. */
  room = ROOM_AWAITED;
  /** The smoothed time a screen with no plates takes to land, ms. */
  private base = BASE_START_MS;
  /** The smoothed time and pixels of the landed batches, whose ratio is the card's rate. */
  private ms = ROOM_AWAITED * START_MS_PER_PX;
  private px = ROOM_AWAITED;

  /** The ms a step of the page's thread may take, by the camera's speed `pace` (0 at rest to 1: map-camera.ts `pace`). */
  targetMs(pace: number): number { return TARGET_REST_MS - (TARGET_REST_MS - TARGET_MOVING_MS) * pace; }

  /** The least a batch may hold, its plates `awaited` or not, the frames coming `first` as far as that (`framesFirst`). */
  least(awaited: boolean, first: number): number { return awaited ? ROOM_AWAITED - (ROOM_AWAITED - ROOM_LEAST) * first : ROOM_LEAST; }

  /** The plate pixels the next batch may hold, `least` at the least. */
  holds(least: number): number { return Math.max(this.room, least); }

  /** The ms a batch sent at `pace`, its plates `awaited` or not, may take to be seen landed. */
  landingMs(pace: number, awaited: boolean): number { return this.base + platesMs(pace, awaited); }

  /** The ms a frame sent at `pace` is in time within: what the live layers are judged by (frame-budget.ts). */
  frameMs(pace: number): number { return FRAME_REST_MS - (FRAME_REST_MS - FRAME_MOVING_MS) * pace; }

  /** A batch of `px` plate pixels was seen landed `ms` after the frame that sent it, `allowed` ms being its limit and `thread` the ms the page's thread took to make it; `screen`: it held the screen. Whether it was late. A batch with plates says how many the card takes; a late one that the page's thread took most of says nothing. */
  landed(px: number, ms: number, allowed: number, thread: number, screen: boolean): boolean {
    const late = ms > allowed;
    if (late && thread > ms / 2) return late;
    if (screen) this.see(px, ms, late);
    if (px <= 0) return late;
    if (late) this.room = Math.max(ROOM_LEAST, this.room * ROOM_SHRINK);
    else if (px >= this.room / 2) this.room = Math.min(ROOM_MOST, this.room * ROOM_GROW);
    this.ms += RATE_WEIGHT * (Math.min(ms, RATE_MOST_MS) - this.ms);
    this.px += RATE_WEIGHT * (px - this.px);
    return late;
  }

  /** What a batch with a screen says of the time of a screen with no plates: all of its time where it held none, or landed sooner than that time is held to be;
   * a frame less than its time where it held about the least and was late, so it was not its plates that made it late (while plates are always waiting, the only word of the screen). */
  private see(px: number, ms: number, late: boolean): void {
    const about = late && px <= ROOM_LEAST * ROOM_GROW;
    if (px > 0 && !about && ms >= this.base) return;
    const screen = px > 0 && about ? Math.max(ms - RENDER_FRAME_MS, RENDER_FRAME_MS) : ms;
    this.base += RATE_WEIGHT * (Math.min(screen, RATE_MOST_MS) - this.base);
  }

  /** Milliseconds `px` pixels of plates take at the measured rate. */
  screenMs(px: number): number { return px * this.ms / this.px; }

  /** Milliseconds a megapixel of plates takes at the measured rate. */
  msPerMp(): number { return this.screenMs(1e6); }
}
