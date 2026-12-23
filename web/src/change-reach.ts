// The box of a change: as large as what it changes in a plate, in m from the map's north-west corner, for moved ground
// and a burn's front alike. A change of a square's own numbers is blended about the square (plate-grid.ts `blendedBox`).
// Each distance here mirrors a shader's (test/change-reach.test.mjs reads them there).

import { PLANT_ASIDE_M, PLANT_NORTH_M } from './lattices';
import type { Squares } from './plate-grid';

/** A rectangle: west, north, east, south. */
export type Rect = [number, number, number, number];

/** Moved ground is read through the samples' centres as a cubic B-spline (lib/land_cells.wgsl `moved_at`): a sample
 * reaches this many sample sides past its own. */
export const SPLINE_PAST_SAMPLES = 1.5;
/** Loose ground is read at a place moved by noise (lib/rock.wgsl `PLACE_WARP`, summed), m. */
export const PLACE_WARP_SUM_M = 120;
/** A group of things reads the ground away from the pixel it marks (lib/landscape_anchor.wgsl `LANDSCAPE_RADIUS_M`, its
 * most, and lib/landscape_groups.wgsl `COVE_SEARCH_STEP_M`, two of them from its anchor), m. */
export const GROUP_READ_M = 110 + 2 * 24;
/** A plant is drawn this far from the ground it stands on, m. */
export const PLANT_M = Math.max(PLANT_ASIDE_M, PLANT_NORTH_M);
/** A burn's marks are read at points moved by noise by this share of a square's side (lib/burn.wgsl `ASH_WARP`). */
export const ASH_WARP_SHARE = 0.25;

/** The rectangle of the plates the moved samples of the box `b` (columns and rows, east and south past it; a sample `dx`
 * by `dy` m) change. */
export function movedRect(b: Rect, dx: number, dy: number): Rect {
  const past = PLACE_WARP_SUM_M + Math.max(GROUP_READ_M, PLANT_M), x = SPLINE_PAST_SAMPLES * dx + past, y = SPLINE_PAST_SAMPLES * dy + past;
  return [b[0] * dx - x, b[1] * dy - y, b[2] * dx + x, b[3] * dy + y];
}

/** The rectangle `r` (m) in squares of `cellM` m (not whole numbers), within a map `w` x `h` squares. */
export function squaresUnder(r: Rect, cellM: number, w: number, h: number): Squares {
  return [Math.max(r[0] / cellM, 0), Math.max(r[1] / cellM, 0), Math.min(r[2] / cellM, w), Math.min(r[3] / cellM, h)];
}

/** The boxes of the parts of the samples `set` (indices of a grid `across` wide) that lie apart: one for each set of
 * samples that touch, sides or corners. */
export function partsApart(set: ReadonlySet<number>, across: number): Rect[] {
  const left = new Set(set), out: Rect[] = [];
  for (const first of set) {
    if (!left.delete(first)) continue;
    const box: Rect = [Infinity, Infinity, -Infinity, -Infinity], open = [first];
    while (open.length) {
      const k = open.pop()!, x = k % across, y = Math.floor(k / across);
      box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x + 1); box[3] = Math.max(box[3], y + 1);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (x + dx >= 0 && x + dx < across && left.delete(k + dy * across + dx)) open.push(k + dy * across + dx);
      }
    }
    out.push(box);
  }
  return out;
}
