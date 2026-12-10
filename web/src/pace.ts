// How sharp the map is drawn: the share of the screen's pixels along each axis it is drawn at, chosen from the time the
// card takes for the frames timed (map-frame.ts `time`). A frame that follows a new tile or a new program costs far more than
// the next, and only part of a frame's cost falls with its pixels: so the share is chosen from the median of the last
// frames, not their mean, and it climbs by trying the next sharper step and keeping it where the frames timed there fit.
import type { Gpu } from './gpu';
import { spend } from './cost';

/** The time a frame may take on the GPU, ms, before the map is drawn at fewer pixels. */
export const FRAME_BUDGET_MS = 16;
/** The shares of the screen's pixels along each axis the map may be drawn at, largest first: few, so the picture does
 * not pump. The smallest are for a slow card (a phone's, close in): a frame drawn whole there is the first, soft
 * picture of a view, which is drawn sharp in tiles once the view rests (map-sharpen.ts `sharpen`), so no single draw holds the
 * card for long and a gesture never waits behind one. */
const SCALES = [1, 0.75, 0.5, 0.35, 0.25];
/** The share is chosen from the median of this many frames timed last at it, and not before `PACE_LEAST` of them. */
const TIMED_FRAMES = 5, PACE_LEAST = 3;
/** A sharper share is tried once the frames timed at the present one take no more than this share of `FRAME_BUDGET_MS`
 * (the next step takes at most 1/r² times as long, so a frame that took half the budget fits in it). */
const TRY_SHARE = 0.5;
/** After a step down, no sharper share is tried for this long, ms: a view too heavy for it is not tried again at once. */
const TRY_AFTER_MS = 10000;

const median = (a: number[]): number => { const s = [...a].sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };

export class Pace {
  /** The share of the screen's pixels along each axis the map is drawn at. */
  share = 1;
  /** The time a frame would take at the screen's pixels, ms: the median of the last frames timed, each as it took by
   * the share of its pixels (0: none timed). */
  fullMs = 0;
  /** The last frames timed in all, as at the screen's pixels, ms; and those timed at the present share, ms. */
  private full: number[] = [];
  private here: number[] = [];
  /** The time before which no sharper share is tried (performance.now, ms). */
  private holdUntil = 0;

  /** Whether any frame was timed. */
  get known(): boolean { return this.full.length > 0; }

  /** Take the time `ms` of a frame drawn at share `r` at time `now` (performance.now, ms); whether the share changed. */
  time(ms: number, r: number, now: number): boolean {
    this.take(ms / (r * r));
    if (r !== this.share) return false;
    this.here.push(ms);
    if (this.here.length > TIMED_FRAMES) this.here.shift();
    if (this.here.length < PACE_LEAST) return false;
    const mid = median(this.here), was = this.share;
    if (mid > FRAME_BUDGET_MS) {
      this.share = SCALES.find(k => k < was && this.fullMs * k * k <= FRAME_BUDGET_MS) ?? SCALES[SCALES.length - 1];
      this.holdUntil = now + TRY_AFTER_MS;
    } else if (mid <= TRY_SHARE * FRAME_BUDGET_MS && now >= this.holdUntil) {
      this.share = [...SCALES].reverse().find(k => k > was) ?? was;
    }
    if (this.share === was) return false;
    this.here = [];
    return true;
  }

  /** Take the time `ms` a whole picture at the screen's pixels took (map-sharpen.ts `sharpen`). */
  take(ms: number): void {
    this.full.push(ms);
    if (this.full.length > TIMED_FRAMES) this.full.shift();
    this.fullMs = median(this.full);
  }
}

/** How often the light of the moving water is drawn (map.ts `beat`), beats a second, the most first. */
const WATER_FPS = [24, 12, 6];
/** A beat may take the GPU this share of its step; a faster one is tried once the beats timed take no more than
 * `WATER_TRY_SHARE` of it. */
const WATER_BEAT_SHARE = 0.5, WATER_TRY_SHARE = 0.2;
/** The beats are timed over this many of the last, and not decided on before `WATER_LEAST` of them. */
const WATER_TIMED = 5, WATER_LEAST = 3;
/** After a step down, no faster beat is tried for this long, ms; a card that cannot beat even at the slowest rate stops
 * the water for this long. */
const WATER_HOLD_MS = 10000;

/** How often the water's light beats, chosen from the time the card takes for the beats timed (as `Pace` chooses the
 * map's pixels): down a step where the median beat takes more than `WATER_BEAT_SHARE` of its step, up where it takes
 * less than `WATER_TRY_SHARE` and the hold is over; none (the water holds still) where the slowest step is too fast for
 * the card, until the hold is over. */
export class WaterPace {
  private step = 0;
  private timed: number[] = [];
  private holdUntil = 0;
  private stopUntil = 0;

  /** Beats a second now. */
  fps(): number { return WATER_FPS[this.step]; }

  /** Whether the card is too slow for the water to move (the slowest rate takes too much of its step). */
  stopped(now: number): boolean { return now < this.stopUntil; }

  /** Take the time `ms` a beat took the GPU at time `now` (performance.now, ms). */
  time(ms: number, now: number): void {
    this.timed.push(ms);
    if (this.timed.length > WATER_TIMED) this.timed.shift();
    if (this.timed.length < WATER_LEAST) return;
    const mid = median(this.timed), step = 1000 / this.fps();
    if (mid > WATER_BEAT_SHARE * step) {
      if (this.step < WATER_FPS.length - 1) this.step++; else this.stopUntil = now + WATER_HOLD_MS;
      this.holdUntil = now + WATER_HOLD_MS;
      this.timed = [];
    } else if (mid <= WATER_TRY_SHARE * step && this.step > 0 && now >= this.holdUntil) {
      this.step--;
      this.timed = [];
    }
  }
}

/** The parts of a frame timed (map-frame.ts `drawGpu`), each ended by `mark`: the plants' marks decided, the ground drawn,
 * the plants and the live layer drawn over it. Each part's time is from when it began to be sent, or the card had done
 * the one before if that is later, till the card has done it (a fence), added to the debug log's sums (cost.ts,
 * `gpu part k`, debug-watch.ts `gpu_ms_parts`): a card with no timer of its own (WebKit's) says which part is slow only
 * this way. It counts the page's own work in sending a part too. */
export class FrameParts {
  /** When the part under way began to be sent, and when the card had done the last part (performance.now, ms). */
  private from = performance.now();
  private lastDone = 0;
  private part = 0;
  constructor(private gpu: Gpu) {}
  /** End the part under way. */
  mark(): void {
    const key = `gpu part ${this.part++}`, from = this.from;
    this.gpu.submit();
    this.gpu.done().then(() => {
      const now = performance.now();
      spend(key, now - Math.max(from, this.lastDone)); spend(`${key} n`, 1);
      this.lastDone = now;
    });
    this.from = performance.now();
  }
}
