// The paths of a square (walk/walk-trails.ts `paths`) as lines for the lines' layer (lines.ts): each rounded, with its seed, how much it is used and the
// animal that wears it most. Pure: the same paths give the same lines.
import { LINE_PATH } from './layout';
import type { Line } from './line-list';
import { round } from './way-route';
import { unit } from './walk/walk-seed';
import type { Trail } from './walk/walk-trail-solve';

/** The rounds of corner cutting a path gets (way-route.ts `round`): its points are a worn cell's middle each, so one round takes the corners of the cells off. */
const PATH_ROUNDS = 1;
/** The stream of a path's seed (walk-seed.ts `unit`). */
const PATH_SEED_STREAM = 71;
/** A path that takes this many passes (2 to this power) is used fully (its `used` is 1); fewer by the log of it. */
const USED_FULL_LOG2 = 12;

/** How much a path of `passes` passes is used, 0 to 1 (the log of it). */
export const usedOf = (passes: number): number => Math.min(Math.max(Math.log2(Math.max(passes, 1)) / USED_FULL_LOG2, 0), 1);

/** The lines of square (`sx`, `sy`)'s `paths`, in the order of the paths. */
export function pathLines(sx: number, sy: number, paths: Trail[]): Line[] {
  return paths.map((t, i) => ({
    key: `path:${sx}:${sy}:${i}`, points: round(t.points, PATH_ROUNDS), seed: unit(sx, sy * 4096 + i, PATH_SEED_STREAM), startS: 0, used: usedOf(t.passes), kind: LINE_PATH,
  }));
}
