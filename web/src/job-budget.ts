// How much work one GPU job holds: every job the map sends (plate rows, the light of moving water, ground tiles, detail layers)
// is sized by one budget, in the unit of its work (pixels drawn, bytes sent) and in real time. The card's time for a job is
// the time of its fence (gpu.ts `job`: from its sending to the look that first saw it signalled), less the period of a frame (the fence is only
// looked at once a frame), or the time the page's thread took to make it where that was longer; the next job of that work holds as much as its target time allows.
import { PLATE_SIDE } from './plate-grid';

/** What a job's work is counted in. */
export type Work = 'plate' | 'beat' | 'ground' | 'detail' | 'animals';

/** The target time of a job while the view moves, ms: a quarter of a frame, so the frame composed behind it is late by little and a touch is answered within a frame. */
const TARGET_MOVING_MS = 4;
/** The target time of a job at rest, ms: more than half a frame, since nothing moves to be late; a larger job costs fewer fences and uploads. */
const TARGET_REST_MS = 10;
/** The smallest job of each work, in its unit: 8 rows of a plate, one plate lit (pixels) and 64 KiB (bytes), so a slow card still moves. */
const FLOOR: Record<Work, number> = { plate: 8 * PLATE_SIDE, beat: PLATE_SIDE ** 2, ground: 65536, detail: 65536, animals: 65536 };
/** A job that came in time and held all it could is followed by one this much larger. */
const GROW = 1.25;
/** The same of bytes (a ground tile is a megabyte, which `GROW` takes some dozen jobs to reach from the floor) while the last job took under this share of its target. */
const GROW_FAST = 2, FAST_SHARE = 0.5, GROWS_FAST: ReadonlySet<Work> = new Set<Work>(['ground', 'detail', 'animals']);
/** A job that took more than this many targets is an overrun. */
const OVERRUN = 3;
/** The cap of a size that overran lifts by this for each job that held all it could and came in time: a cliff is met again after some dozens of jobs, not at once. */
const CAP_LIFT = 1.02;
/** The weight of the last job in the cost of a unit. */
const COST_RECENT = 0.5;
/** The least time a job is thought to take, ms, so a job seen at the next frame costs something. */
const COST_LEAST_MS = 0.25;
/** The period of a frame before any was seen, ms. */
const FRAME_FIRST_MS = 1000 / 60;
/** How fast the frame period follows a shorter and a longer frame: it falls to a fast frame at once and rises slowly, so a job that stretched a frame does not become the period. */
const PERIOD_FALL = 0.5, PERIOD_RISE = 0.05;

/** A job sent: what it holds. */
export interface Sent { work: Work; key: number; units: number; asked: number; moving: boolean; /** The ms the page's thread took to make the job (set once it is sent). */ thread: number }

export class JobBudget {
  private readonly size = new Map<string, number>();
  /** The size last set for each work and mode: a key not met yet starts from it. */
  private readonly last = new Map<string, number>();
  /** The most a job of a work, depth and mode may hold after one of that work ran over its target (none where none did). */
  private readonly cap = new Map<string, number>();
  private readonly cost = new Map<string, number>();
  private period = FRAME_FIRST_MS;
  private lastFrame = 0;
  /** How long the card has had the oldest unfinished work of the page, ms, as the frame began (0: it owes none). */
  private behind = 0;

  /** A frame of the page begins at `now`, ms, the card having held its oldest unfinished work `behind` ms: the period of a frame follows the gaps between frames. */
  frame(now: number, behind: number): void {
    this.behind = behind;
    const gap = now - this.lastFrame;
    if (this.lastFrame > 0 && gap > 0) this.period += (gap < this.period ? PERIOD_FALL : PERIOD_RISE) * (gap - this.period);
    this.lastFrame = now;
  }

  /** The time a job or a step of the page's thread may take, ms: the target of the mode, the view `moving` or at rest (the one source of the targets). */
  targetMs(moving: boolean): number { return moving ? TARGET_MOVING_MS : TARGET_REST_MS; }

  /** The units the next job of `work` holds at most (`key`: the depth of a plate, else 0), the view `moving` or at rest: what was learned for it (`learned`) less the share of its target time the card
   * owes already: the time its oldest unfinished work has been held beyond a frame is time spent, so the job holds the rest of the target, and at least the floor. */
  units(work: Work, key: number, moving: boolean): number {
    const target = this.targetMs(moving), owed = Math.max(this.behind - this.period, 0);
    return Math.max(this.learned(work, key, moving) * Math.max(target - owed, 0) / target, FLOOR[work]);
  }

  /** The units a job of `work` may hold on a card that owes nothing: the size last set for that key, else for the work and mode, else the floor. */
  private learned(work: Work, key: number, moving: boolean): number { return Math.max(this.size.get(slotOf(work, key, moving)) ?? this.last.get(modeOf(work, moving)) ?? FLOOR[work], FLOOR[work]); }

  /** A job of `units` (of the `asked` it might have held) was sent. */
  sent(work: Work, key: number, units: number, asked: number, moving: boolean): Sent { return { work, key, units, asked, moving, thread: 0 }; }

  /** The job `s` was seen landed, its fence `fenceMs` after its sending (its time is the card's, or the page thread's where that was longer): the next of its work grows where it came in its target time and held all it could,
   * and holds what the target allows of the time it took where it did not. */
  landed(s: Sent, fenceMs: number): void {
    const took = Math.max(fenceMs - this.period, s.thread, COST_LEAST_MS), target = this.targetMs(s.moving), slot = slotOf(s.work, s.key, s.moving);
    const was = this.learned(s.work, s.key, s.moving), cost = `${s.work}:${s.key}`, before = this.cost.get(cost), ms = took / s.units;
    this.cost.set(cost, before === undefined ? ms : before + COST_RECENT * (ms - before));
    // (A job smaller than it might be, for want of work, shows nothing of how big a job may be when it lands in time.) A size that ran over its target many times is a cliff of the card, which
    // the cost of the smaller jobs before it does not show: the work grows no more than to half of it, and the limit lifts a small step for each job that comes in time at it.
    if (took > OVERRUN * target) this.cap.set(slot, Math.max(s.units / 2, FLOOR[s.work]));
    const cap = this.cap.get(slot) ?? Infinity, grow = GROWS_FAST.has(s.work) && took < FAST_SHARE * target ? GROW_FAST : GROW;
    const full = s.units * grow > s.asked, next = took <= target ? (full ? Math.min(s.units * grow, Math.max(cap, s.units)) : this.learned(s.work, s.key, s.moving)) : (s.units * target) / took;
    if (took <= target && full && s.units * grow > cap) this.cap.set(slot, Math.max(cap, s.units) * CAP_LIFT);
    // (A job asked for less than was learned, for the time the card owed, and in time, shows nothing against the size learned.)
    const kept = Math.max(took <= target && s.asked < was ? Math.max(next, was) : next, FLOOR[s.work]);
    this.size.set(slot, kept);
    this.last.set(modeOf(s.work, s.moving), kept);
  }

  /** The cost of a megapixel of plates at each depth measured, ms: [depth, ms]. */
  msPerMp(): [number, number][] { return [...this.cost].filter(([k]) => k.startsWith('plate:')).map(([k, ms]) => [+k.slice(6), ms * 1e6]); }

  /** Milliseconds `px` pixels of plates at `depth` are thought to take (0: none timed). */
  screenMs(depth: number, px: number): number { return (this.cost.get(`plate:${depth}`) ?? 0) * px; }
}

/** The items of `items` a job of `limit` units holds, the one lit longest ago first (`age`: when it was last drawn, smaller is older), each taking `each` units; the first always, so a job is never empty. */
export function oldestWithin<T>(items: T[], age: (item: T) => number, each: number, limit: number): T[] {
  return [...items].sort((a, b) => age(a) - age(b)).slice(0, Math.max(1, Math.floor(limit / each)));
}

const modeOf = (work: Work, moving: boolean): string => `${work}:${moving ? 'm' : 'r'}`;
const slotOf = (work: Work, key: number, moving: boolean): string => `${work}:${key}:${moving ? 'm' : 'r'}`;
