// The cells the takers' frames showed (herds.ts `TakerCell`): a frame lists only the cells that hold takers now, so the edges of a cell the
// herds left are kept here, as the map does not change them. The ways' index (way-index.ts) and the treks (treks.ts) read them.
import type { TakerCell } from './herds';
import type { CellBox } from './herd-places';
import type { V2 } from './walk/walk-types';

export class KnownCells {
  private cells = new Map<number, CellBox>();

  /** Learn the cells of a frame of the takers. */
  learn(cells: TakerCell[]): void {
    for (const c of cells) if (!this.cells.has(c.cell)) this.cells.set(c.cell, { cell: c.cell, west: c.west, north: c.north, east: c.east, south: c.south });
  }

  /** Forget all (a new world). */
  clear(): void { this.cells.clear(); }

  /** The edges of cell `cell` (none: the cell is not known). */
  box(cell: number): CellBox | null { return this.cells.get(cell) ?? null; }

  /** The middle of cell `cell`, in squares (none: the cell is not known). */
  middle(cell: number): V2 | null {
    const k = this.cells.get(cell);
    return k ? [(k.west + k.east) / 2, (k.north + k.south) / 2] : null;
  }
}
