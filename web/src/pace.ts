// How often the animations beat (the water's light, the live layer's frames), chosen from the time the card takes for the beats timed.
/** The median of `a`, sorted in `by` (a list of the same length that is kept, so a frame allocates nothing). */
function median(a: number[], by: number[]): number {
  by.length = a.length;
  for (let i = 0; i < a.length; i++) {
    let j = i;
    for (; j > 0 && by[j - 1] > a[i]; j--) by[j] = by[j - 1];
    by[j] = a[i];
  }
  const h = by.length >> 1;
  return by.length % 2 ? by[h] : (by[h - 1] + by[h]) / 2;
}

/** How often the water's light beats (map.ts `beat`), beats a second, the most first. */
const WATER_FPS = [60, 30, 20, 12];
/** How often the live layer is composed while anything in it moves (live-pass.ts), frames a second, the most first. */
const LIVE_FPS = [60, 30, 20];
/** A beat may take the GPU this share of its step; a faster one is tried once the beats timed take no more than
 * `BEAT_TRY_SHARE` of it. */
const BEAT_SHARE = 0.5, BEAT_TRY_SHARE = 0.2;
/** The beats are timed over this many of the last, and not decided on before `BEAT_LEAST` of them. */
const BEATS_TIMED = 5, BEAT_LEAST = 3;
/** After a step down, no faster beat is tried for this long, ms; a card that cannot beat even at the slowest rate stops
 * the beat for this long. */
const BEAT_HOLD_MS = 10000;

/** How often an animation beats, chosen from the time the card takes for the beats timed (as the plate queue's budget
 * chooses a draw's size, plate-queue.ts): down a step where the median beat takes more than `BEAT_SHARE` of its step, up where it takes
 * less than `BEAT_TRY_SHARE` and the hold is over; none (it holds still) where the slowest step is too fast for
 * the card, until the hold is over. */
export class BeatPace {
  private step = 0;
  private timed: number[] = [];
  private readonly sorted: number[] = [];
  private holdUntil = 0;
  private stopUntil = 0;

  /** `rates`: the beats a second it may beat at, the most first. */
  constructor(private rates: readonly number[]) {}

  /** Beats a second now. */
  fps(): number { return this.rates[this.step]; }

  /** The next slower rate, or the current rate at the bottom. */
  protected slowerFps(): number { return this.rates[Math.min(this.step + 1, this.rates.length - 1)]; }

  /** Whether the card is too slow for it to beat (the slowest rate takes too much of its step). */
  stopped(now: number): boolean { return now < this.stopUntil; }

  /** Revisit a throttled beat on the shared scheduler even if no other layer is moving. */
  resumeIn(now: number): number { return this.stopped(now) ? this.stopUntil - now : Infinity; }

  /** Start a new run of measurements without changing the chosen pace or its hold. */
  protected clearTiming(): void { this.timed.length = 0; }

  /** Take the time `ms` a beat took the GPU at time `now` (performance.now, ms). */
  time(ms: number, now: number): void {
    this.timed.push(ms);
    if (this.timed.length > BEATS_TIMED) this.timed.shift();
    if (this.timed.length < BEAT_LEAST) return;
    const mid = median(this.timed, this.sorted), step = 1000 / this.fps();
    if (mid > BEAT_SHARE * step) this.slower(now, true);
    else if (mid <= BEAT_TRY_SHARE * step) this.faster(now);
  }

  /** Only a measured GPU time can stop the animation at the lowest rate. */
  protected slower(now: number, mayStop: boolean): void {
    if (this.step < this.rates.length - 1) this.step++;
    else if (mayStop) this.stopUntil = now + BEAT_HOLD_MS;
    this.holdUntil = now + BEAT_HOLD_MS;
    this.clearTiming();
  }

  protected faster(now: number): void {
    if (this.step > 0 && now >= this.holdUntil) {
      this.step--;
      this.clearTiming();
    }
  }
}

/** At distant scales the smaller visible motion needs no more than twelve beats a second. */
const WATER_DISTANT_M_PER_PX = 10;
/** Beyond a metre a pixel the current advances by less than two pixels a second. */
const WATER_MIDDLE_M_PER_PX = 1;
/** A hardware sample remains authoritative for this long, ms. */
const WATER_TIMER_FRESH_MS = 2000;
/** Screen observations must cover this long and this many frames before judging pressure. */
const WATER_WINDOW_MS = 500, WATER_WINDOW_LEAST = 6;
/** Longer gaps do not describe continuous screen work, ms. */
const WATER_GAP_MS = 250;
/** A slow screen submit or a fence older than ordinary frame delivery indicates pressure, ms. */
const WATER_SUBMIT_MS = 30, WATER_FENCE_MS = 50;
/** Whole CPU composition above this time indicates pressure, ms. */
const WATER_COMPOSE_MS = 30;
/** At least this share of observed frames must show pressure. */
const WATER_PRESSURE_SHARE = 0.25;
/** Cadence below this share of the requested rate is too slow, allowing ordinary screen quantization. */
const WATER_CADENCE_SHARE = 0.65;
/** A cadence sample counts as busy when work occupies at least this share of its interval. */
const WATER_BUSY_SHARE = 0.5;

export class WaterPace extends BeatPace {
  private timerAt = -Infinity;
  private fallback = false;
  private windowAt = 0;
  private lastAt = -Infinity;
  private observations = 0;
  private pressured = 0;
  private queuePressured = 0;
  private busy = 0;
  private windowFps = 0;
  /** Consecutive pressured (positive) or healthy (negative) windows. */
  private streak = 0;
  constructor() { super(WATER_FPS); }

  /** Record a hardware screen timer; it takes precedence over screen pressure. */
  override time(ms: number, now: number): void {
    if (!Number.isFinite(ms) || ms < 0 || !Number.isFinite(now)) return;
    if (this.fallback) { this.clearTiming(); this.fallback = false; }
    this.resetPressure();
    this.timerAt = now;
    super.time(ms, now);
  }

  /** Source of feedback for the diagnostic recording. */
  source(now: number): string {
    if (now - this.timerAt < WATER_TIMER_FRESH_MS) return 'timer';
    return now - this.lastAt <= WATER_GAP_MS ? 'fence' : 'idle';
  }

  /** One sample per completed screen. Idle gaps, invisible water and stale observations break a run. */
  pressure(now: number, visible: boolean, submitMs: number | null, fenceMs: number | null, metresPerPx?: number, composeMs: number | null = null): void {
    const valid = (ms: number | null) => ms === null || Number.isFinite(ms) && ms >= 0;
    if (!Number.isFinite(now) || !visible || !valid(submitMs) || !valid(fenceMs) || !valid(composeMs) || (submitMs === null && fenceMs === null && composeMs === null)) {
      this.resetPressure();
      return;
    }
    if (now - this.timerAt < WATER_TIMER_FRESH_MS && now >= this.timerAt) { this.resetPressure(); return; }
    if (!this.fallback) { this.clearTiming(); this.fallback = true; }
    const target = metresPerPx !== undefined && Number.isFinite(metresPerPx) && metresPerPx >= 0 ? this.fpsAt(metresPerPx) : 0;
    if (now <= this.lastAt || now - this.lastAt > WATER_GAP_MS || (this.observations > 0 && target !== this.windowFps)) {
      this.resetPressure();
    }
    if (this.observations === 0) { this.windowAt = now; this.windowFps = target; }
    else if (Math.max(submitMs ?? 0, (fenceMs ?? 0) + (composeMs ?? 0)) >= WATER_BUSY_SHARE * (now - this.lastAt)) this.busy++;
    this.lastAt = now;
    this.observations++;
    const queuePressure = (submitMs !== null && submitMs >= WATER_SUBMIT_MS) || (fenceMs !== null && fenceMs >= WATER_FENCE_MS);
    if (queuePressure) this.queuePressured++;
    if (queuePressure || (composeMs !== null && composeMs >= WATER_COMPOSE_MS)) this.pressured++;
    if (now - this.windowAt < WATER_WINDOW_MS) return;
    const achieved = 1000 * (this.observations - 1) / (now - this.windowAt);
    const cadencePressure = target > 0 && achieved < target * WATER_CADENCE_SHARE && this.busy / (this.observations - 1) >= WATER_PRESSURE_SHARE;
    const workPressure = this.pressured / this.observations >= WATER_PRESSURE_SHARE;
    const queueWindow = this.queuePressured / this.observations >= WATER_PRESSURE_SHARE;
    if (this.observations < WATER_WINDOW_LEAST) this.streak = 0;
    else if (workPressure || cadencePressure) this.streak = Math.max(0, this.streak) + 1;
    else if (this.pressured === 0) this.streak = Math.min(0, this.streak) - 1;
    else this.streak = 0;
    if (this.streak >= BEAT_LEAST) { if (queueWindow || this.slowerFps() + 1e-9 >= achieved) this.slower(now, false); this.streak = 0; }
    if (this.streak <= -BEAT_LEAST) { this.faster(now); this.streak = 0; }
    this.observations = 0; this.pressured = 0; this.queuePressured = 0; this.busy = 0;
  }

  private resetPressure(): void {
    this.observations = 0; this.pressured = 0; this.queuePressured = 0; this.busy = 0; this.streak = 0; this.lastAt = -Infinity;
  }

  fpsAt(metresPerPx: number): number {
    const limit = metresPerPx >= WATER_DISTANT_M_PER_PX ? WATER_FPS[3] : metresPerPx >= WATER_MIDDLE_M_PER_PX ? WATER_FPS[1] : WATER_FPS[0];
    return Math.min(this.fps(), limit);
  }
}

/** The pace of the live layer's frames, one for all its layers. */
export class LivePace extends BeatPace { constructor() { super(LIVE_FPS); } }
