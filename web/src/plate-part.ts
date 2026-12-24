// Which part of a plate is drawn (docs/handover.md 8.5): a plate drawn again starts as a copy of the plate it takes the place of and draws only what changed since. Pure: no GPU, no DOM.
import type { Version } from './map-version';
import type { Box } from './gpu';
import type { Slot } from './plate-store';
import { type Grid, type PlateAt, type Squares, PLATE_SIDE, cutSquares, joinSquares, plateRect } from './plate-grid';

/** What a plate was drawn with that a copy of it carries over: the drawn pixels a css pixel, which choose what is large enough to draw, and whether it took a layer of the trees' and of the water's arrays. */
export interface Drawn { dpr: number; trees: boolean; water: boolean }

/** The side layers a plate still holds (a later plate may have taken them, plate-side.ts). */
export interface Sides { trees: boolean; water: boolean }

/** Whether what is drawn of a plate starts as a copy of the one before (`copy`), and the part of its layer then drawn, texels (west, north, width, height). */
export interface Part { copy: boolean; part: Box }

/** The texels a part is grown by each side: a texel is filtered from what lies beside it, and what is sized in pixels (a line's edge, a shadow's, a small mark) reaches a few texels past the squares a change names. */
export const PART_MARGIN = 4;

const WHOLE_PLATE: Part = { copy: false, part: [0, 0, PLATE_SIDE, PLATE_SIDE] };

/** The part of the plate at `at` to draw for version `v` on a screen of `dpr`, `basis` being the plate it takes the place of (null: none) and `sides` the side layers that one still holds. The whole plate where there
 * is nothing to start from: none, one of an older whole version or another screen, or one that lost a side layer it was drawn with. Else what is due in it, with the boxes of `v` it is behind. */
export function platePart(g: Grid, at: PlateAt, basis: Slot | null, sides: Sides, v: Pick<Version, 'id' | 'base' | 'boxes'>, dpr: number): Part {
  const drawn = basis?.drawn;
  if (!basis || !drawn || basis.version < v.base || drawn.dpr !== dpr || (drawn.trees && !sides.trees) || (drawn.water && !sides.water)) return WHOLE_PLATE;
  const rect = plateRect(g, at);
  let due: Squares | null = basis.due;
  if (basis.version < v.id) for (const box of v.boxes ?? []) due = joinSquares(due, cutSquares(box, rect));
  if (!due) return { copy: true, part: [0, 0, 0, 0] };
  const texels = PLATE_SIDE / (rect[2] - rect[0]), clamp = (t: number) => Math.min(Math.max(t, 0), PLATE_SIDE);
  const x0 = clamp(Math.floor((due[0] - rect[0]) * texels) - PART_MARGIN), y0 = clamp(Math.floor((due[1] - rect[1]) * texels) - PART_MARGIN);
  const w = clamp(Math.ceil((due[2] - rect[0]) * texels) + PART_MARGIN) - x0, h = clamp(Math.ceil((due[3] - rect[1]) * texels) + PART_MARGIN) - y0;
  return w === PLATE_SIDE && h === PLATE_SIDE ? WHOLE_PLATE : { copy: true, part: [x0, y0, w, h] };
}
