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

  /** Whether the card is too slow for it to beat (the slowest rate takes too much of its step). */
  stopped(now: number): boolean { return now < this.stopUntil; }

  /** Revisit a throttled beat on the shared scheduler even if no other layer is moving. */
  resumeIn(now: number): number { return this.stopped(now) ? this.stopUntil - now : Infinity; }

  /** Take the time `ms` a beat took the GPU at time `now` (performance.now, ms). */
  time(ms: number, now: number): void {
    this.timed.push(ms);
    if (this.timed.length > BEATS_TIMED) this.timed.shift();
    if (this.timed.length < BEAT_LEAST) return;
    const mid = median(this.timed, this.sorted), step = 1000 / this.fps();
    if (mid > BEAT_SHARE * step) {
      if (this.step < this.rates.length - 1) this.step++; else this.stopUntil = now + BEAT_HOLD_MS;
      this.holdUntil = now + BEAT_HOLD_MS;
      this.timed = [];
    } else if (mid <= BEAT_TRY_SHARE * step && this.step > 0 && now >= this.holdUntil) {
      this.step--;
      this.timed = [];
    }
  }
}

/** At distant scales the smaller visible motion needs no more than twelve beats a second. */
const WATER_DISTANT_M_PER_PX = 10;
/** Beyond a metre a pixel the current advances by less than two pixels a second. */
const WATER_MIDDLE_M_PER_PX = 1;
export class WaterPace extends BeatPace {
  constructor() { super(WATER_FPS); }
  fpsAt(metresPerPx: number): number {
    const limit = metresPerPx >= WATER_DISTANT_M_PER_PX ? WATER_FPS[3] : metresPerPx >= WATER_MIDDLE_M_PER_PX ? WATER_FPS[1] : WATER_FPS[0];
    return Math.min(this.fps(), limit);
  }
}

/** The pace of the live layer's frames, one for all its layers. */
export class LivePace extends BeatPace { constructor() { super(LIVE_FPS); } }
