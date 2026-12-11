// What the walk reads of the page and how it is built over the page's ground (walk-nav.ts).
import type { Laws } from '../land-laws';
import type { NavLie } from '../ground';
import type { CoverField } from '../canopy';
import { canopyAt, undergrowthAt } from '../paint';

/** What the walk reads of the page (`navOf` builds it): the map, the terrain's samples, the channel law, the walk's tiles
 * of each square, the frame's liquid and the trees' cover; `stamp` moves when a tile came or the flows changed. */
export interface NavWorld {
  squares: [number, number]; cellM: number; texelM: number; across: number; sampleM: number; stepMost: number; tileSide: number; laws: Laws;
  /** The walk's tile of square (x, y), or null while it is not made (asked for then, unless `ask` is false). */
  tile(x: number, y: number, ask?: boolean): NavLie | null;
  pondLevels(): Float32Array;
  flowAt(k: number): number;
  floodAt(k: number): number;
  /** The trees' cover field (null: none), which `canopy` and `undergrowth` read. */
  field(): CoverField | null;
  canopy(x: number, y: number): number;
  undergrowth(x: number, y: number): number;
  stamp(): number;
  /** Moves when the ground's liquid or form changed (a flow, a flood, an edit), not when a tile of it was read in. */
  edits(): number;
}


/** The trees' canopy and the undergrowth over a point, as shares of the ground closed (0..1), read from the cover's field
 * `field()` (null: none) of squares `cellM` m wide, each blended between the squares' centres as the GPU blends the field
 * (paint.ts `canopyAt`, `undergrowthAt`). */
export function coverOf(field: () => CoverField | null, cellM: number): { canopy: (x: number, y: number) => number; undergrowth: (x: number, y: number) => number } {
  return {
    canopy: (x, y) => { const f = field(); return f ? canopyAt(f.data, f.w, f.h, x / cellM, y / cellM)[0] : 0; },
    undergrowth: (x, y) => { const f = field(); return f ? undergrowthAt(f.data, f.w, f.h, x / cellM, y / cellM) : 0; },
  };
}
