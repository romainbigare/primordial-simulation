// Where the edits' frames changed the cells' table, kept till the frame is published (page-view.ts `publish`: a version begun before would read the old tables), then told to the map as places (map.ts `swept`), which draws them
// again with the rows of those squares as the world has them now.
import type { CellTable } from './cell-table';
import { BLEND_SQUARES, type Squares } from './plate-grid';

/** What is told: a box of squares to draw again, the squares in it whose rows are new and how long it fades in, ms (none: a place's own). */
export type Tell = (box: Squares, rows: Uint32Array, fadeMs?: number) => void;

export class Edited {
  private readonly cells = new Set<number>();
  private fadeMs: number | undefined;

  /** An edit's frame changed the rows of the cells `changed`; it fades in over `fadeMs` (none: a place's own fade), the longest asked for of those not told yet. */
  note(changed: Uint32Array, fadeMs?: number): void {
    changed.forEach(c => this.cells.add(c));
    if (fadeMs !== undefined) this.fadeMs = Math.max(this.fadeMs ?? 0, fadeMs);
  }

  /** A publish of the tables of `table` over a map `w` x `h` squares: each changed cell is told, its box grown by the squares a number is blended into. Without its cover (`covered` false: fire plays and the cover stands as it was)
   * they are told again at the publish that has it. */
  tell(table: CellTable, w: number, h: number, covered: boolean, tell: Tell): void {
    for (const c of this.cells) {
      const squares = table.squaresOf(c);
      if (!squares.length) continue;
      let x0 = w, y0 = h, x1 = 0, y1 = 0;
      for (const i of squares) {
        const x = i % w, y = Math.floor(i / w);
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1);
      }
      tell([Math.max(x0 - BLEND_SQUARES, 0), Math.max(y0 - BLEND_SQUARES, 0), Math.min(x1 + BLEND_SQUARES, w), Math.min(y1 + BLEND_SQUARES, h)], squares, this.fadeMs);
    }
    if (covered) this.clear();
  }

  /** Nothing is left to tell (a new world). */
  clear(): void { this.cells.clear(); this.fadeMs = undefined; }
}
