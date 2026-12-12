// The list of lines the lines' layer draws (lines.ts): each line is a polyline of metres from the map's corner, cut into segments, one
// instance each in the layer's draw. A segment is a row of the lines' table (live-rows.ts, `LINE_TEXELS` texels), relative to the list's own origin so a
// far place keeps its digits, and the card reads it by `textureLoad` (lines.wgsl). The rows go to the table by id (row-sync.ts): a segment keeps its row
// while its line stands, so a line put or let go sends only its own rows. The list changes only when a set of lines is put (`replace`) or the lines
// that came in have settled (`settle`). A line that stays through a new set (the same key and shape) is not touched; one that goes fades out in
// `LINE_FADE_S` and is dropped by a later `settle`; one that comes fades in. Times are the page's real seconds, whole; a row holds them wrapped
// (live-time.ts `liveS`).
import { LINE_FADE_S, LINE_TREK } from './layout';
import { RowSync, rowTime } from './row-sync';
import type { V2 } from './walk/walk-types';

/** One line: a key that names it across sets, its points (m from the map's corner), how much it is used (0 to 1), its class (`LINE_TREK` or
 * `LINE_PATH`), and its own clock: a path's seed of 0 to 1 (its pulse's phase), a trek's start (the real time its walk began, s, wrapped: live-time.ts `liveS`). */
export interface Line { key: string; points: V2[]; seed: number; startS: number; used: number; kind: number }

/** A trek's head walks a square's side in this many real seconds, at every zoom and gear. */
export const TREK_SQUARE_S = 3;
/** The metres a trek's head walks in a real second on a map of squares of `cellM` m (the card draws the line behind it, treks.ts places its rider). */
export const trekSpeed = (cellM: number): number => cellM / TREK_SQUARE_S;
/** The segments the list holds at most (the rows of the table; the rest of a set is not drawn). */
export const SEGMENTS_MOST = 8192;
/** A line's segments take ids in a span of this many (a line of more segments is cut short). */
const SEGMENTS_SPAN = 4096;
/** A set's change is settled this long after it came in, s (past the fade): lines gone are dropped, lines born are whole. */
const SETTLE_SLACK_S = 0.2;
/** A kept line's key and its shape tell it from another by a sum of its numbers; the sum's weights. */
const SIG_STEP = 0.7548776662466927;

/** A line as the list holds it: its number, the distance along it at each point and in all, when it was born and when it went (s of the real time;
 * -1: none). */
interface Entry { no: number; line: Line; sig: string; along: number[]; born: number; gone: number }

/** The distances along `points`, m (the first 0). */
export function alongOf(points: V2[]): number[] {
  const along = [0];
  for (let i = 1; i < points.length; i++) along.push(along[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  return along;
}

/** What names a line's shape: its key, class, and a sum of its points (a changed line is a new line). */
function signature(l: Line): string {
  let sum = 0;
  l.points.forEach((p, i) => { sum += (p[0] * SIG_STEP + p[1]) * (1 + (i % 7)); });
  return `${l.key}:${l.kind}:${l.points.length}:${sum.toFixed(3)}:${l.seed.toFixed(3)}:${l.used.toFixed(2)}`;
}

export class LineList {
  private place: V2 = [0, 0];
  private entries: Entry[] = [];
  /** The real time the next settle is due at (s), or -1. */
  private settleAt = -1;
  private dirty = false;
  private made = 0;

  /** Whether the rows wait to be sent to the table. */
  get due(): boolean { return this.dirty; }

  /** The lines are now `lines`, at real time `nowS`: the lines of the set before that are not among them go, the new come in over them. */
  replace(lines: Line[], nowS: number): void {
    const wanted = new Map(lines.map(l => [signature(l), l]));
    let changed = false;
    for (const e of this.entries) {
      if (e.gone >= 0) continue;
      if (wanted.delete(e.sig)) continue;
      e.gone = nowS; changed = true;
    }
    for (const [sig, line] of wanted) { this.entries.push({ no: this.made++, line, sig, along: alongOf(line.points), born: nowS, gone: -1 }); changed = true; }
    if (!changed) return;
    this.settleAt = nowS + LINE_FADE_S + SETTLE_SLACK_S;
    this.dirty = true;
  }

  /** Settle what has faded at real time `nowS`: lines gone are dropped, lines born are whole (no born time kept, so a wrap of the clock cannot bring them in again). */
  settle(nowS: number): void {
    if (this.settleAt < 0 || nowS < this.settleAt) return;
    this.settleAt = -1;
    this.entries = this.entries.filter(e => e.gone < 0 || nowS - e.gone < LINE_FADE_S);
    for (const e of this.entries) if (e.born >= 0 && nowS - e.born >= LINE_FADE_S) e.born = -1;
    this.dirty = true;
  }

  /** The origin the segments' places are relative to (m from the map's corner). */
  get origin(): V2 { return this.place; }
  /** The segments are laid from `origin` on (every row changes). */
  set origin(at: V2) { if (at[0] !== this.place[0] || at[1] !== this.place[1]) { this.place = at; this.dirty = true; } }

  /** The table is new: all the rows are to be sent again. */
  invalidate(): void { this.dirty = true; }

  /** Make the rows `rows` holds those of the segments of the lines: each at its row by the line's number and its own number in the line. */
  sync(rows: RowSync): void {
    const ids: number[] = [], at: [Entry, number][] = [];
    for (const e of this.entries) {
      for (let i = 0; i + 1 < e.line.points.length && i < SEGMENTS_SPAN && ids.length < SEGMENTS_MOST; i++) {
        if (e.along[i + 1] <= e.along[i]) continue;
        ids.push(e.no * SEGMENTS_SPAN + i); at.push([e, i]);
      }
    }
    rows.set(ids, (n, row) => segmentRow(at[n][0], at[n][1], this.place, row));
    this.dirty = false;
  }
}

/** The row of segment `i` of entry `e`, `LINE_TEXELS` texels: its two ends, the point before and the point after (m, from the origin; the segment's own end
 * where the line stops), the distance along the line at both ends and the line's length, the line's clock (a path's seed, a trek's start), how much it
 * is used, when it was born and when it went (the real time kept wrapped; -1: none), and its class plus one (a row of zeros is no line). */
function segmentRow(e: Entry, i: number, [ox, oy]: V2, d: Float32Array): void {
  const pts = e.line.points, a = pts[i], b = pts[i + 1], p = pts[i - 1] ?? a, n = pts[i + 2] ?? b, length = e.along[e.along.length - 1];
  d[0] = a[0] - ox; d[1] = a[1] - oy; d[2] = b[0] - ox; d[3] = b[1] - oy;
  d[4] = p[0] - ox; d[5] = p[1] - oy; d[6] = n[0] - ox; d[7] = n[1] - oy;
  d[8] = e.along[i]; d[9] = e.along[i + 1]; d[10] = length; d[11] = e.line.kind === LINE_TREK ? e.line.startS : e.line.seed;
  d[12] = e.line.used; d[13] = rowTime(e.born); d[14] = rowTime(e.gone); d[15] = e.line.kind + 1;
}
