// The most discharge about each of the terrain's samples (land-flows.ts `dischargeNear`), kept for each of the two frames
// of the flows as the flows are: made where the latest changed, and brought down to the frame before where that turns.
// The maximum over a square of samples is the running maximum along the rows and then along the columns, each in a time
// that does not grow with the square's side (van Herk 1992; Gil and Werman 1993): the line is cut into pieces as long as
// the window, and a window is the end of one piece and the start of the next. A discharge is no less than nothing, so
// its 16-bit floats are in the order of their bits, and the maxima are taken of those.
import { unhalf } from './canopy';
import type { Box } from './gpu';
import { POND_STEPS } from './layout';

/** How far about a sample the most is taken, samples. */
const NEAR_REACH = POND_STEPS + 1, NEAR_SPAN = 2 * NEAR_REACH + 1;

/** Of one frame: of each sample what it carries, the most of that along its row within `NEAR_REACH`, and the most of that
 * along its column, which is the most about it; and the most of each row. */
interface Kept { own: Uint16Array; along: Uint16Array; near: Uint16Array; rows: Uint16Array }

export class AboutMost {
  private readonly latest: Kept;
  private readonly before: Kept;
  /** The most any sample's discharge is in either frame, m³/s. */
  most = 0;
  /** Whether the flows were ever made. */
  private made = false;
  private line = new Uint16Array(0);
  private starts = new Uint16Array(0);
  private ends = new Uint16Array(0);

  constructor(private readonly across: number, private readonly down: number) {
    const frame = (): Kept => ({ own: new Uint16Array(across * down), along: new Uint16Array(across * down), near: new Uint16Array(across * down), rows: new Uint16Array(down) });
    this.latest = frame();
    this.before = frame();
  }

  /** The most about sample `k` in either frame, m³/s (Infinity before the first flows, and outside the map). */
  at(k: number): number { return this.made && k < this.across * this.down ? unhalf(Math.max(this.latest.near[k], this.before.near[k])) : Infinity; }

  /** The latest flows `data` changed in `boxes`: make the most of the latest anew wherever they reach. */
  make(data: Uint16Array, boxes: Box[]): void {
    const { across, down } = this, { own, along, near, rows } = this.latest;
    this.made = true;
    for (const [x, y, w, h] of boxes) for (let r = y; r < y + h; r++) {
      for (let k = r * across + x; k < r * across + x + w; k++) own[k] = data[4 * k] & 0x8000 ? 0 : data[4 * k];
      let m = 0;
      for (let k = r * across; k < (r + 1) * across; k++) if (own[k] > m) m = own[k];
      rows[r] = m;
    }
    // (Along the rows first, all of them: the columns read the rows about each box.)
    for (const [x, y, w, h] of boxes) {
      const [x0, , wide] = this.about(x, y, w, h);
      for (let r = y; r < y + h; r++) this.sweep(own, along, r * across, 1, across, x0, x0 + wide);
    }
    for (const [x, y, w, h] of boxes) {
      const [x0, y0, wide, high] = this.about(x, y, w, h);
      for (let c = x0; c < x0 + wide; c++) this.sweep(along, near, c, across, down, y0, y0 + high);
    }
    this.count();
  }

  /** The frame before took the latest flows in `boxes`: so does its most. */
  turn(boxes: Box[]): void {
    const { across, latest, before } = this;
    for (const box of boxes) {
      const [x, y, w, h] = box, [x0, y0, wide, high] = this.about(x, y, w, h);
      for (let r = y; r < y + h; r++) {
        before.own.set(latest.own.subarray(r * across + x, r * across + x + w), r * across + x);
        before.along.set(latest.along.subarray(r * across + x0, r * across + x0 + wide), r * across + x0);
        before.rows[r] = latest.rows[r];
      }
      for (let r = y0; r < y0 + high; r++) before.near.set(latest.near.subarray(r * across + x0, r * across + x0 + wide), r * across + x0);
    }
    this.count();
  }

  /** The box of the samples within `NEAR_REACH` of the box from (`x`, `y`), `w` x `h`. */
  private about(x: number, y: number, w: number, h: number): Box {
    const x0 = Math.max(x - NEAR_REACH, 0), y0 = Math.max(y - NEAR_REACH, 0);
    return [x0, y0, Math.min(x + w + NEAR_REACH, this.across) - x0, Math.min(y + h + NEAR_REACH, this.down) - y0];
  }

  private count(): void {
    let m = 0;
    for (let r = 0; r < this.down; r++) m = Math.max(m, this.latest.rows[r], this.before.rows[r]);
    this.most = unhalf(m);
  }

  /** Of the line of `len` numbers of `src` from `first`, `step` apart, the most within `NEAR_REACH` of each of the places
   * [`from`, `to`), into the same places of `dst`. */
  private sweep(src: Uint16Array, dst: Uint16Array, first: number, step: number, len: number, from: number, to: number): void {
    const a = from - NEAR_REACH, size = to - from + 2 * NEAR_REACH;
    if (this.line.length < size) { this.line = new Uint16Array(size); this.starts = new Uint16Array(size); this.ends = new Uint16Array(size); }
    const { line, starts, ends } = this;
    // (Past the line's ends stands nothing: 0, the least a most is.)
    const lead = Math.max(-a, 0), tail = Math.min(len - a, size);
    line.fill(0, 0, lead);
    for (let j = lead, k = first + (a + lead) * step; j < tail; j++, k += step) line[j] = src[k];
    line.fill(0, tail, size);
    for (let piece = 0; piece < size; piece += NEAR_SPAN) {
      const end = Math.min(piece + NEAR_SPAN, size);
      for (let j = piece, m = 0; j < end; j++) { const v = line[j]; if (v > m) m = v; starts[j] = m; }
      for (let j = end - 1, m = 0; j >= piece; j--) { const v = line[j]; if (v > m) m = v; ends[j] = m; }
    }
    for (let i = from, k = first + from * step; i < to; i++, k += step) {
      const j = i - from, p = ends[j], q = starts[j + 2 * NEAR_REACH];
      dst[k] = p > q ? p : q;
    }
  }
}
