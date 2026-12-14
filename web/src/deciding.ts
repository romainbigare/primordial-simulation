// The cells of a plate's marks decided a few at a time. `CoverMarks.decide` (textures.ts) prepares a decision: the rectangles of the marks pass (a texel a cell, each of four words) and of the
// reach pass (the cells whose marks reach each cell); `decideSome` draws as many of their rows as a job of the budget (job-budget.ts `decide`) holds, in order, so a plate's decision is
// as many jobs as its cells ask and no first slice of a plate hides the cost.
import type { Draw, Gpu } from './gpu';
import type { MarkSet } from './textures';

/** The cells of a decision still to be decided (`CoverMarks.decide`): the cells of each lattice's rows, as the marks pass writes their words and then as the reach pass
 * looks at the cells about them, in rectangles of the texture (x, y, w, h), taken from the front a few rows at a time (`decideSome`), so a job holds as many cells as its budget asks. */
export interface Deciding {
  /** Cells to decide, all together and still to do (a cell is a texel of the marks pass and one of the reach pass). */
  cells: number;
  left: number;
  /** The rectangles still to draw, in order, and the pass each is of. */
  todo: { pass: 'marks' | 'reach'; rect: number[] }[];
  /** The binds of the marks pass, and of the reach pass (with the words decided). */
  binds: { marks: Draw['binds']; reach: Draw['binds'] };
  into: MarkSet;
  /** What `into.kept` is once the last cell is decided. */
  kept: NonNullable<MarkSet['kept']>;
}

/** Decide up to `limit` cells of `d` on `gpu` (rows of rectangles from the front, at least one row): the marks pass, then the reach pass. The cells decided; `d.left` is 0 once all are, and the decision is then `kept` in its textures. */
export function decideSome(gpu: Pick<Gpu, 'pass'>, d: Deciding, limit: number): number {
  let done = 0;
  while (d.todo.length && done < limit) {
    const pass = d.todo[0].pass, p = gpu.pass(pass === 'marks' ? d.into.words : d.into.reach!);
    while (d.todo.length && d.todo[0].pass === pass && done < limit) {
      const [x, y, w, h] = d.todo[0].rect, rows = Math.min(h, Math.max(Math.floor(((limit - done) * 2) / w), 1));
      p.draw(pass, { rect: [x, y, w, rows], binds: d.binds[pass] }, false);
      done += (w * rows) / 2;
      if (rows === h) d.todo.shift(); else d.todo[0].rect = [x, y + rows, w, h - rows];
    }
    p.end();
  }
  d.left = Math.max(d.left - done, 0);
  if (!d.todo.length) d.into.kept = d.kept;
  return done;
}
