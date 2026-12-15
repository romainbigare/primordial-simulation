// The blocks of the trees' tiles decided a few at a time. `Vegetation.prepare` (vegetation.ts) makes a decision of the blocks a plate reads: the rectangles of the atlas to draw (tree-tiles.ts `missing`), the marks of
// every block before the reach words of any (a block's reach reads the marks of the blocks about it); `decideSome` draws as many of their rows as a job of the budget (job-budget.ts `decide`) holds, in order, so a plate's
// decision is as many jobs as its cells ask and no first slice of a plate hides the cost.
import type { Draw, Gpu, Target, Texture } from './gpu';

/** A rectangle of the atlas to draw (x, y, w, h texels) in a pass, with the bindings of the tile it is in, and what to do once its last row is drawn (the blocks in it are decided: tree-tiles.ts `BlockRect`).
 * The ground job's (`ground`: the layers of a generation's field it makes, textures.ts `groundTodo`) are drawn into their own targets `into`, a texel a square. */
export interface Decide { pass: 'marks' | 'reach' | 'ground'; rect: number[]; binds: Draw['binds']; landed: () => void; into?: Target[] }

/** The cells of the marks' passes (a texel of each) a texel of the ground job counts for: it decides each lattice's groups' plants `GROUND_DRAWS` times over (lib/mark_ground.wgsl; measured, docs/costs.md). */
const GROUND_CELLS = 200;
/** The cells a texel of rectangle `t` counts for: half a cell of the marks' pass, a cell of both of them. */
const cellsOf = (t: Pick<Decide, 'pass'>): number => (t.pass === 'ground' ? GROUND_CELLS : 0.5);

/** The cells of a decision still to be decided: the rectangles to draw, taken from the front a few rows at a time (`decideSome`), so a job holds as many cells as its budget asks. */
export interface Deciding {
  /** Cells to decide, all together and still to do (a cell is a texel of the marks pass and one of the reach pass). */
  cells: number;
  left: number;
  /** The rectangles still to draw, in order. */
  todo: Decide[];
  /** The textures of the atlas the marks' four words and the reach words are drawn into. */
  words: Texture[];
  reach: Texture;
}

/** A decision of the rectangles `todo`: the ground job's first (the marks read what it makes), the marks' before the reach words'. */
export function decidingOf(todo: Decide[], atlas: { words: Texture[]; reach: Texture }): Deciding {
  const ordered = (['ground', 'marks', 'reach'] as const).flatMap(pass => todo.filter(t => t.pass === pass)), cells = ordered.reduce((n, t) => n + t.rect[2] * t.rect[3] * cellsOf(t), 0);
  return { cells, left: cells, todo: ordered, words: atlas.words, reach: atlas.reach };
}

/** Decide up to `limit` cells of `d` on `gpu` (rows of rectangles from the front, at least one row): the ground job, the marks pass, then the reach pass. The cells decided; `d.left` is 0 once all are. */
export function decideSome(gpu: Pick<Gpu, 'pass'>, d: Deciding, limit: number): number {
  let done = 0;
  while (d.todo.length && done < limit) {
    const first = d.todo[0], pass = first.pass, p = gpu.pass(first.into ?? (pass === 'marks' ? d.words : d.reach));
    while (d.todo.length && d.todo[0].pass === pass && d.todo[0].into === first.into && done < limit) {
      const t = d.todo[0], [x, y, w, h] = t.rect, unit = cellsOf(t), rows = Math.min(h, Math.max(Math.floor((limit - done) / (w * unit)), 1));
      p.draw(pass, { rect: [x, y, w, rows], binds: t.binds }, false);
      done += w * rows * unit;
      if (rows === h) { t.landed(); d.todo.shift(); } else t.rect = [x, y + rows, w, h - rows];
    }
    p.end();
  }
  d.left = Math.max(d.left - done, 0);
  return done;
}
