// The paths of a square (walk/walk-trails.ts `paths`) as lines for the lines' layer (lines.ts): each rounded, with its seed, how much it is used and the
// animal that wears it most. Pure: the same paths give the same lines.
import { LINE_PATH } from './layout';
import type { Line } from './line-list';
import { round, usedOf } from './way-join';
import { unit } from './walk/walk-seed';
import type { Trail } from './walk/walk-trail-solve';

/** The rounds of corner cutting a path gets (way-join.ts `round`): its points are a worn cell's middle each, so one round takes the corners of the cells off. */
const PATH_ROUNDS = 1;
/** The stream of a path's seed (walk-seed.ts `unit`). */
const PATH_SEED_STREAM = 71;

/** The lines of square (`sx`, `sy`)'s `paths`, in the order of the paths. */
export function pathLines(sx: number, sy: number, paths: Trail[]): Line[] {
  return paths.map((t, i) => ({
    key: `path:${sx}:${sy}:${i}`, points: round(t.points, PATH_ROUNDS), seed: unit(sx, sy * 4096 + i, PATH_SEED_STREAM), used: usedOf(t.passes), animal: t.animal, kind: LINE_PATH, herd: null,
  }));
}
