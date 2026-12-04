// How sharp the map is drawn: the share of the screen's pixels along each axis it is drawn at, chosen from the time the
// card takes for the frames timed (map.ts `time`). A frame that follows a new tile or a new program costs far more than
// the next, and only part of a frame's cost falls with its pixels: so the share is chosen from the median of the last
// frames, not their mean, and it climbs by trying the next sharper step and keeping it where the frames timed there fit.

/** The time a frame may take on the GPU, ms, before the map is drawn at fewer pixels. */
export const FRAME_BUDGET_MS = 16;
/** The shares of the screen's pixels along each axis the map may be drawn at, largest first: few, so the picture does
 * not pump, and none under a half. */
const SCALES = [1, 0.75, 0.5];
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

  /** Take the time `ms` a whole picture at the screen's pixels took (map.ts `sharpen`). */
  take(ms: number): void {
    this.full.push(ms);
    if (this.full.length > TIMED_FRAMES) this.full.shift();
    this.fullMs = median(this.full);
  }
}
