// How often the animations beat (water, animals' gait), chosen from the time the card takes for the beats timed.
const median = (a: number[]): number => { const s = [...a].sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };

/** How often the water's light beats (map.ts `beat`), beats a second, the most first. */
const WATER_FPS = [24, 12, 6];
/** How often the animals' live layer beats while a walking body is long enough for its gait to show (creatures.ts `moving`), the most first. */
const GAIT_FPS = [30, 20, 15, 10];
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
  private holdUntil = 0;
  private stopUntil = 0;

  /** `rates`: the beats a second it may beat at, the most first. */
  constructor(private rates: readonly number[]) {}

  /** Beats a second now. */
  fps(): number { return this.rates[this.step]; }

  /** The beats a second of its slowest step. */
  get slowest(): number { return this.rates[this.rates.length - 1]; }

  /** Whether the card is too slow for it to beat (the slowest rate takes too much of its step). */
  stopped(now: number): boolean { return now < this.stopUntil; }

  /** Take the time `ms` a beat took the GPU at time `now` (performance.now, ms). */
  time(ms: number, now: number): void {
    this.timed.push(ms);
    if (this.timed.length > BEATS_TIMED) this.timed.shift();
    if (this.timed.length < BEAT_LEAST) return;
    const mid = median(this.timed), step = 1000 / this.fps();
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

/** The pace of the water's light. */
export class WaterPace extends BeatPace { constructor() { super(WATER_FPS); } }

/** The pace of the animals' beat. */
export class GaitPace extends BeatPace { constructor() { super(GAIT_FPS); } }
