// The list of lines the lines' layer draws (lines.ts): each line is a polyline of metres from the map's corner, cut into segments, one
// instance each in the layer's draw. The segments' numbers are laid in a float texture's rows (`LINE_TEXELS` texels a segment, `LINES_ACROSS`
// to a row) that the card reads by `textureLoad` (lines.wgsl), relative to the list's own origin so a far place keeps its digits. The list
// changes only when a set of lines is put (`replace`) or the lines that came in have settled (`settle`): the numbers are then laid again in
// place, and sent once. A line that stays through a new set (the same key and shape) is not touched; one that goes fades out in `LINE_FADE_S`
// and is dropped by a later `settle`; one that comes fades in.
import { LINES_ACROSS, LINE_FADE_S, LINE_TEXELS, LINE_TREK, REAL_WRAP_S } from './layout';
import type { V2 } from './walk/walk-types';

/** One line: a key that names it across sets, its points (m from the map's corner), how much it is used (0 to 1), its class (`LINE_TREK` or
 * `LINE_PATH`), and its own clock: a path's seed of 0 to 1 (its pulse's phase), a trek's start (the real time its walk began, s modulo `REAL_WRAP_S`). */
export interface Line { key: string; points: V2[]; seed: number; startS: number; used: number; kind: number }

/** The floats of one segment: its two ends, the point before and the point after (m, from the origin), its distance along its line at both ends,
 * its line's length, its line's clock (a path's seed, a trek's start); how much it is used, when it was born and when it went (s, the real time
 * kept modulo `REAL_WRAP_S`; -1: none), its class. */
const SEGMENT_FLOATS = 4 * LINE_TEXELS;
/** A trek's head walks a square's side in this many real seconds, at every zoom and gear. */
export const TREK_SQUARE_S = 3;
/** The metres a trek's head walks in a real second on a map of squares of `cellM` m (the card draws the line behind it, treks.ts places its rider). */
export const trekSpeed = (cellM: number): number => cellM / TREK_SQUARE_S;
/** The segments the list holds at most (the rest of a set is not drawn). */
export const SEGMENTS_MOST = LINES_ACROSS * 64;
/** A set's change is settled this long after it came in, s (past the fade): lines gone are dropped, lines born are whole. */
const SETTLE_SLACK_S = 0.2;
/** A kept line's key and its shape tell it from another by a sum of its numbers; the sum's weights. */
const SIG_STEP = 0.7548776662466927;

/** A line as the list holds it: when it was born and when it went (s of the real time modulo `REAL_WRAP_S`; -1: none). */
interface Entry { line: Line; sig: string; born: number; gone: number }

/** The real seconds from `from` to `now`, the clock kept modulo `REAL_WRAP_S`. */
const age = (now: number, from: number): number => ((now - from) % REAL_WRAP_S + REAL_WRAP_S) % REAL_WRAP_S;

/** What names a line's shape: its key, class, and a sum of its points (a changed line is a new line). */
function signature(l: Line): string {
  let sum = 0;
  l.points.forEach((p, i) => { sum += (p[0] * SIG_STEP + p[1]) * (1 + (i % 7)); });
  return `${l.key}:${l.kind}:${l.points.length}:${sum.toFixed(3)}:${l.seed.toFixed(3)}:${l.used.toFixed(2)}`;
}

export class LineList {
  /** The segments' numbers in the texture's rows (grown in place by doubling, never made anew while the list stays within it). */
  data = new Float32Array(SEGMENT_FLOATS * LINES_ACROSS * 4);
  /** The segments laid in `data`. */
  segments = 0;
  /** Whether `data` holds numbers not sent yet. */
  due = false;
  /** The origin the segments' places are relative to (m from the map's corner). */
  origin: V2 = [0, 0];
  private entries: Entry[] = [];
  /** The real time the next settle is due at (s), or -1. */
  private settleAt = -1;

  /** The rows `data` can hold. */
  get capacity(): number { return this.data.length / (SEGMENT_FLOATS * LINES_ACROSS); }
  /** The lines are now `lines`, at real time `nowS` (modulo `REAL_WRAP_S`): the lines of the set before that are not among them go, the new come in over them. */
  replace(lines: Line[], nowS: number): void {
    const wanted = new Map(lines.map(l => [signature(l), l]));
    let changed = false;
    for (const e of this.entries) {
      if (e.gone >= 0) continue;
      if (wanted.delete(e.sig)) continue;
      e.gone = nowS; changed = true;
    }
    for (const [sig, line] of wanted) { this.entries.push({ line, sig, born: nowS, gone: -1 }); changed = true; }
    if (!changed) return;
    this.settleAt = (nowS + LINE_FADE_S + SETTLE_SLACK_S) % REAL_WRAP_S;
    this.lay();
  }

  /** Settle what has faded at real time `nowS`: lines gone are dropped, lines born are whole (no born time kept, so a wrap of the clock cannot bring them in again). */
  settle(nowS: number): void {
    if (this.settleAt < 0 || age(nowS, this.settleAt) > REAL_WRAP_S / 2) return;
    this.settleAt = -1;
    this.entries = this.entries.filter(e => e.gone < 0 || age(nowS, e.gone) < LINE_FADE_S);
    for (const e of this.entries) if (e.born >= 0 && age(nowS, e.born) >= LINE_FADE_S) e.born = -1;
    this.lay();
  }

  /** Lay the segments of the lines in `data` (origin first: the middle of the box of all points). */
  private lay(): void {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const e of this.entries) for (const p of e.line.points) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
    this.origin = x0 <= x1 ? [(x0 + x1) / 2, (y0 + y1) / 2] : [0, 0];
    this.segments = 0;
    for (const e of this.entries) this.segmentsOf(e);
    this.due = true;
  }

  /** Lay the segments of entry `e`: at each, the points before and after (the segment's own end where the line stops), the distance along the line and the line's length. */
  private segmentsOf(e: Entry): void {
    const pts = e.line.points, [ox, oy] = this.origin;
    const along = [0];
    for (let i = 1; i < pts.length; i++) along.push(along[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const length = along[along.length - 1];
    for (let i = 0; i + 1 < pts.length && this.segments < SEGMENTS_MOST; i++) {
      if (along[i + 1] <= along[i]) continue;
      if ((this.segments + 1) * SEGMENT_FLOATS > this.data.length) this.grow();
      const a = pts[i], b = pts[i + 1], p = pts[i - 1] ?? a, n = pts[i + 2] ?? b, at = this.segments++ * SEGMENT_FLOATS, d = this.data;
      d[at] = a[0] - ox; d[at + 1] = a[1] - oy; d[at + 2] = b[0] - ox; d[at + 3] = b[1] - oy;
      d[at + 4] = p[0] - ox; d[at + 5] = p[1] - oy; d[at + 6] = n[0] - ox; d[at + 7] = n[1] - oy;
      d[at + 8] = along[i]; d[at + 9] = along[i + 1]; d[at + 10] = length; d[at + 11] = e.line.kind === LINE_TREK ? e.line.startS : e.line.seed;
      d[at + 12] = e.line.used; d[at + 13] = e.born; d[at + 14] = e.gone; d[at + 15] = e.line.kind;
    }
  }

  /** Make room for twice the rows (the texture is made anew by its owner, `grew`). */
  private grow(): void {
    const more = new Float32Array(this.data.length * 2);
    more.set(this.data);
    this.data = more;
  }
}
