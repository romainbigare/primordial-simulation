// Where the groups of a slot of takers in a square have their homes, told by arithmetic: no group is made to know it. Try `j` of
// the home of group `k` is point `k + 1 + j * HOME_JUMP` of the square's and slot's own R2 sequence (seed.ts `r2`), and the home is
// the first of its tries that is dry. So a group's home does not move as the groups before it come and go, and the groups whose
// homes lie in a part of the square are found by walking the sequence's points and keeping those that fall in it (`homesIn`).
import { R2_STEP, r2, unit } from '../seed';
import type { SquareSlot } from '../herd-cells';
import type { V2 } from './walk-types';

/** A group's home is tried this many times along its sequence, each this many groups on, before it is left out (no dry home). */
export const HOME_TRIES = 6;
const HOME_JUMP = 97;
/** How much wider than the box, as a share of the square, the walk of the sequence looks, for the rounding of its running sums. */
const SUM_SLACK = 1e-6;

/** A rectangle of the map, m from its corner: west, north, east, south. */
export type Box = [number, number, number, number];

/** The shift of the sequences of slot `s` in its square. */
export const shiftOf = (s: Pick<SquareSlot, 'sx' | 'sy' | 'row'>): [number, number] => [unit(s.sx, s.sy, 61 + s.row), unit(s.sx, s.sy, 71 + s.row)];

/** The point, m from the map's corner, that try `j` of the home of group `k` of slot `s` stands at. */
export function homeTry(s: Pick<SquareSlot, 'sx' | 'sy' | 'row'>, k: number, j: number, cellM: number): V2 {
  const [u, v] = r2(k + 1 + j * HOME_JUMP, shiftOf(s));
  return [(s.sx + u) * cellM, (s.sy + v) * cellM];
}

/** The home of group `k` of slot `s`: the first of its tries that is `dry`, or none. */
export function firstHome(s: Pick<SquareSlot, 'sx' | 'sy' | 'row'>, k: number, cellM: number, dry: Dry): V2 | null {
  for (let j = 0; j < HOME_TRIES; j++) {
    const p = homeTry(s, k, j, cellM);
    if (dry(k, p[0], p[1])) return p;
  }
  return null;
}

/** Whether the point (`x`, `y`), m, may be the home of group `k`. */
export type Dry = (k: number, x: number, y: number) => boolean;

/** What a search before has told: every group under `count` whose home lies in `box`. */
export interface Known { box: Box; count: number }

/** Whether the point (`x`, `y`) lies in `box`. */
export const inBox = (box: Box, x: number, y: number): boolean => x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3];

/** Give `found` each group `k` under `count` of slot `s` whose home lies in `box` and is not `known`, with its home. Nothing is made
 * or judged for a point of the sequence outside the box: a slot has up to a million. */
export function homesIn(s: Pick<SquareSlot, 'sx' | 'sy' | 'row'>, count: number, cellM: number, box: Box, known: Known | null, dry: Dry, found: (k: number, home: V2) => void): void {
  const x0 = box[0] / cellM - s.sx - SUM_SLACK, y0 = box[1] / cellM - s.sy - SUM_SLACK, x1 = box[2] / cellM - s.sx + SUM_SLACK, y1 = box[3] / cellM - s.sy + SUM_SLACK;
  if (x1 < 0 || y1 < 0 || x0 > 1 || y0 > 1 || count <= 0) return;
  const shift = shiftOf(s), [a, b] = R2_STEP, last = count + (HOME_TRIES - 1) * HOME_JUMP;
  /** Point `n` of the sequence, m: each way as `r2` has it. */
  const atX = (n: number): number => (s.sx + (shift[0] + n * a) % 1) * cellM, atY = (n: number): number => (s.sy + (shift[1] + n * b) % 1) * cellM;
  /** The groups whose home is point `n`: those that have it as a dry try and no dry try before. */
  const groupsAt = (n: number): void => {
    const x = atX(n), y = atY(n);
    if (!inBox(box, x, y)) return;
    const from = known && inBox(known.box, x, y) ? known.count : 0;
    for (let j = 0; j < HOME_TRIES; j++) {
      const k = n - 1 - j * HOME_JUMP;
      if (k < from) return;
      if (k >= count || !dry(k, x, y)) continue;
      let first = true;
      for (let i = 0; i < j && first; i++) { const m = k + 1 + i * HOME_JUMP; first = !dry(k, atX(m), atY(m)); }
      if (first) found(k, [x, y]);
    }
  };
  let u = (shift[0] + a) % 1, v = (shift[1] + b) % 1;
  for (let n = 1; n <= last; n++) {
    if (u >= x0 && u <= x1 && v >= y0 && v <= y1) groupsAt(n);
    // (A subtraction, not a remainder, which takes ten times as long.)
    u += a; if (u >= 1) u -= 1;
    v += b; if (v >= 1) v -= 1;
  }
}
