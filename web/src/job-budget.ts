// How much work one GPU job holds: every job the map sends that has a size to choose (a plate's marks decided and its rows, the light of moving water, detail layers, the animals' sprites)
// is sized by one rule, in the unit of its work (pixels drawn, bytes sent; a cell of a plate's marks decided counts as the pixels it costs, `cellPx`). A job holds what its target time allows at a fixed cost
// for a unit of its work, times the share of that the card has shown it can do: a job that ran over its target halves the share,
// and each job in time brings it back toward the whole.
import { PLATE_SIDE } from './plate-grid';

/** What a job's work is counted in. */
export type Work = 'plate' | 'ground' | 'detail' | 'animals';

/** The target time of a job while the view moves fast, ms: a quarter of a frame, so the frame composed behind it is late by little and a touch is answered within a frame. */
const TARGET_MOVING_MS = 4;
/** The target time of a job at rest, ms: more than half a frame, since nothing moves to be late; a larger job costs fewer fences and uploads. */
const TARGET_REST_MS = 10;
/** The ms a unit of each work is thought to cost on a phone: 100 ms a megapixel of plates drawn or lit (the plate jobs of the phone's logs hold 50 000 to 130 000 pixels in 10 ms), 0.5 ms for a thousand cells of marks decided (both passes: the pixels a cell counts for, `cellPx`) and 4 ms a megabyte sent. A ground tile is an indivisible job. */
const COST_MS: Record<Work | 'decide', number> = { plate: 1e-4, decide: 5e-4, ground: 4e-6, detail: 4e-6, animals: 4e-6 };
/** The smallest job of each work, in its unit: 8 rows of a plate, one plate lit (pixels) and 64 KiB (bytes), so a slow card still moves. */
const FLOOR: Record<Work, number> = { plate: 8 * PLATE_SIDE, ground: 0, detail: 65536, animals: 65536 };
/** A job that took more than this many targets is an overrun: the share of the card's cost that the next jobs of its work hold is halved. */
const OVERRUN = 2;
/** The least share a work holds to: a card that overruns at the floor does not make the estimate of a screenful of plates unbounded. */
const SHARE_LEAST = 1 / 64;
/** Each job of a work that is not an overrun brings its share back by this much, up to the whole. */
const RECOVER = 1.25;
/** A missed active frame caps supporting work for the next few frames, without compounding a job overrun. */
const LATE_FRAME_SHARE = 0.5;
/** The frame deadline and normal fence polling allowance, ms. */
export const RENDER_FRAME_MS = 1000 / 60;
/** At most four times the initial throughput, even on a very fast sample. */
const RATE_LIMIT = 4;
/** Weight of the latest hardware sample in the cost fit. */
const WEIGHT = 0.125;
/** Net clean completions needed for each timer-less capacity increase. */
const CLEAN_JOBS = 8;
/** A neutral completion removes one unit of evidence, tolerating occasional ambiguous polls. */
const CLEAN_DECAY = 1;
/** A clean job must use at least half the default target's estimated work. */
const CLEAN_WORK_SHARE = 0.5;
/** Timer-less capacity grows slowly and is capped at twice the default. */
// Two increases make room for two whole 258² plates at rest, six for three.
const PLATE_CAPACITY_STEP = 1 / 6, GROUND_CAPACITY_STEP = 0.125, CLEAN_LIMIT = 2;
/** A busy fence or expensive submission reduces timer-less capacity. */
const CLEAN_SHRINK = 0.75;
/** A clean frame and fence must be close to one 60 Hz deadline. */
const CLEAN_DEADLINE = 1.2;
/** A cheap submission uses at most this share of its job target. */
const CLEAN_THREAD_SHARE = 0.25;

/** Estimated speculative work allowed in any rolling second, ms. */
const SPECULATIVE_MS = 40;
/** Rolling window for speculative work, ms. */
const SPECULATIVE_WINDOW_MS = 1000;

/** Estimate fixed overhead and cost per unit by exponentially weighted least squares. */
class PassCost {
  private size = 0;
  private time = 0;
  private variance = 0;
  private covariance = 0;
  fixed = 0;
  constructor(readonly initial: number, public rate = initial) {}

  record(units: number, ms: number): void {
    if (!(units > 0 && ms > 0 && Number.isFinite(ms))) return;
    if (!this.size) { this.size = units; this.time = ms; return; }
    const dx = units - this.size, dy = ms - this.time;
    this.size += WEIGHT * dx;
    this.time += WEIGHT * dy;
    this.variance = (1 - WEIGHT) * (this.variance + WEIGHT * dx * dx);
    this.covariance = (1 - WEIGHT) * (this.covariance + WEIGHT * dx * dy);
    const slope = this.variance > (this.size * WEIGHT) ** 2 ? this.covariance / this.variance : this.time / this.size;
    const rate = slope > 0 ? Math.min(slope, this.time / this.size) : this.time / this.size;
    this.rate = Math.max(this.initial / RATE_LIMIT, Math.min(this.initial * RATE_LIMIT, rate));
    this.fixed = Math.max(0, Math.min(TARGET_MOVING_MS / 2, this.time - this.rate * this.size));
  }
}

/** A job sent: its work, what it holds, its target time (ms), and the ms the page's thread took to make it (set once it is sent). */
export interface Sent { work: Work; units: number; target: number; thread: number }

export class JobBudget {
  /** The share of the estimated cost each work holds to (1: the card does what is thought; less after an overrun). */
  private readonly share = new Map<Work, number>();
  private costs = new Map<Work, PassCost>();
  private lastFrame = 0;
  private frameShare = 1;
  private frameNumber = 0;
  private cleanFrame = false;
  private readonly sentFrame = new WeakMap<Sent, number>();
  private readonly clean = new Map<Work, { count: number; capacity: number }>();
  private speculative = new Map<string, { at: number; cost: number }>();
  private speculativeUsed = 0;
  private speculativeBlocked = false;

  private expireSpeculation(now: number): void {
    // Admission times are monotonic. Stop at the first live entry.
    for (const [key, entry] of this.speculative) {
      if (now - entry.at < SPECULATIVE_WINDOW_MS) break;
      this.speculativeUsed -= entry.cost;
      this.speculative.delete(key);
    }
    if (!this.speculative.size) this.speculativeUsed = 0;
  }

  /** Admit estimated speculative GPU and worker milliseconds against the same rolling allowance.
   * A key stays admitted until its charge expires, so replanning cannot charge it twice. */
  speculate(key: string, ms: number, now: number): boolean {
    this.expireSpeculation(now);
    if (this.speculative.has(key)) return true;
    const cost = Math.max(0, ms);
    if (!Number.isFinite(cost) || cost > SPECULATIVE_MS * LATE_FRAME_SHARE) return false;
    if (this.speculativeUsed + cost > SPECULATIVE_MS * this.frameShare) { this.speculativeBlocked = true; return false; }
    this.speculativeUsed += cost;
    this.speculative.set(key, { at: now, cost });
    return true;
  }

  /** Delay until blocked speculative work can be reconsidered, or Infinity if none is blocked. */
  speculationWait(now: number): number {
    this.expireSpeculation(now);
    if (!this.speculativeBlocked) return Infinity;
    if (!this.speculative.size) { this.speculativeBlocked = false; return 0; }
    return Math.max(0, this.speculative.values().next().value!.at + SPECULATIVE_WINDOW_MS - now);
  }

  /** The timer has woken the planner to reconsider blocked work. */
  speculationWake(): void { this.speculativeBlocked = false; }


  /** A long gap only misses a deadline if work was outstanding. Idle time never stretches the budget. */
  frame(now: number, active = true): boolean {
    const gap = now - this.lastFrame;
    const late = active && this.lastFrame > 0 && gap > RENDER_FRAME_MS * 1.5;
    this.frameNumber++;
    this.cleanFrame = active && this.lastFrame > 0 && gap > 0 && gap <= RENDER_FRAME_MS * CLEAN_DEADLINE;
    if (late || !active) for (const state of this.clean.values()) {
      state.count = 0;
      if (late) state.capacity = Math.max(1, state.capacity * CLEAN_SHRINK);
    }
    if (active) this.frameShare = late ? LATE_FRAME_SHARE : Math.min(1, this.frameShare * RECOVER);
    this.lastFrame = now;
    return late;
  }

  /** Only hardware samples enter the fit. A late fence also includes queueing and polling delays. */
  measured(s: Sent, ms: number): void {
    let cost = this.costs.get(s.work);
    if (!cost) this.costs.set(s.work, cost = new PassCost(COST_MS[s.work]));
    cost.record(s.units, ms);
  }

  /** The time a job or a step of the page's thread may take, ms: the target at rest, less the way to the target while the view moves that the camera's speed has gone, `pace` (0 at rest to 1: camera-motion.ts `pace`; the one source of the targets). */
  targetMs(pace: number): number { return TARGET_REST_MS - (TARGET_REST_MS - TARGET_MOVING_MS) * pace; }

  /** Size work within its target. When sharing a late frame, allow only the first recovery step until cadence recovers. */
  units(work: Work, pace: number, screenPending = false): number {
    const fit = this.costs.get(work);
    const pressuredScreen = screenPending && this.frameShare < 1 && (work === 'plate' || work === 'ground');
    const capacity = fit || pressuredScreen ? 1 : this.clean.get(work)?.capacity ?? 1;
    const share = Math.min(this.frameShare, this.shareOf(work), pressuredScreen ? LATE_FRAME_SHARE * RECOVER : 1);
    return Math.max((this.targetMs(pace) - (fit?.fixed ?? 0)) * share * capacity / (fit?.rate ?? COST_MS[work]), FLOOR[work]);
  }

  /** Spend partial progress towards the next clean capacity step only if it completes a plate.
   * The final draw closes the batch. A late frame, busy poll or hardware timing disables rounding. */
  plateRows(drawn: number, left: number, budget: number): number {
    const remaining = PLATE_SIDE - drawn, fit = Math.floor(left / PLATE_SIDE);
    if (fit >= remaining) return remaining;
    const state = this.clean.get('plate');
    if (!state?.count || !this.cleanFrame || this.costs.has('plate') || this.frameShare < 1 || this.shareOf('plate') < 1) return fit;
    const extra = Math.min(CLEAN_LIMIT - state.capacity, PLATE_CAPACITY_STEP * state.count / CLEAN_JOBS);
    const allowance = budget * extra / state.capacity;
    return remaining * PLATE_SIDE <= left + allowance ? remaining : fit;
  }

  private shareOf(work: Work): number { return this.share.get(work) ?? 1; }

  /** A job of `units` was sent. */
  sent(work: Work, units: number, pace: number): Sent {
    const job = { work, units, target: this.targetMs(pace), thread: 0 };
    this.sentFrame.set(job, this.frameNumber);
    return job;
  }

  /** Frame pressure still slows animations. A busy shared fence includes the screen, so only an unshared busy fence or CPU time charges this work. */
  landed(s: Sent, fenceMs: number, sawBusy: boolean, shared = false): number {
    const pressure = Math.max(fenceMs - RENDER_FRAME_MS, s.thread), share = this.shareOf(s.work);
    const charged = sawBusy && !shared ? pressure : s.thread;
    this.share.set(s.work, charged > OVERRUN * s.target ? Math.max(share / 2, SHARE_LEAST) : Math.min(share * RECOVER, 1));
    this.cleanCompletion(s, fenceMs, sawBusy);
    this.sentFrame.delete(s);
    return pressure;
  }

  private cleanCompletion(s: Sent, fenceMs: number, sawBusy: boolean): void {
    if ((s.work !== 'plate' && s.work !== 'ground') || this.costs.has(s.work)) return;
    let state = this.clean.get(s.work);
    if (!state) this.clean.set(s.work, state = { count: 0, capacity: 1 });
    const expensive = !Number.isFinite(s.thread) || s.thread < 0 || s.thread > s.target * CLEAN_THREAD_SHARE;
    if (sawBusy || expensive) {
      state.count = 0;
      state.capacity = Math.max(1, state.capacity * CLEAN_SHRINK);
    } else if (Number.isFinite(s.units) && s.units >= CLEAN_WORK_SHARE * s.target / COST_MS[s.work] && this.cleanFrame && this.sentFrame.get(s) === this.frameNumber - 1 && fenceMs >= 0 && fenceMs <= RENDER_FRAME_MS * CLEAN_DEADLINE && this.frameShare === 1 && this.shareOf(s.work) === 1) {
      if (++state.count >= CLEAN_JOBS) {
        state.capacity = Math.min(CLEAN_LIMIT, state.capacity + (s.work === 'plate' ? PLATE_CAPACITY_STEP : GROUND_CAPACITY_STEP));
        state.count = 0;
      }
    } else state.count = Math.max(0, state.count - CLEAN_DECAY);
  }

  /** The pixels of a plate's job that a cell of its marks decided costs: the one cost table's ratio, so a job holds the decision of a plate and its rows within one target. */
  cellPx(): number { return COST_MS.decide / COST_MS.plate; }

  /** Milliseconds a megapixel of plates is thought to take. */
  msPerMp(): number { return this.screenMs(1e6); }

  /** Milliseconds `px` pixels of plates are thought to take. */
  screenMs(px: number): number { return this.estimateMs('plate', px); }

  /** Estimated cost of a draw or transfer using the same measurements as job sizing. */
  estimateMs(work: Work, units: number): number {
    const fit = this.costs.get(work);
    return (fit?.fixed ?? 0) + (fit?.rate ?? COST_MS[work]) * units / this.shareOf(work);
  }
}
