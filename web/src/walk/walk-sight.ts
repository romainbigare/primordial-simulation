// What a view asks of a timetable's groups (walk-timetable.ts): the window their homes are looked for in, the view grownBox by a margin,
// so a pan looks again only when the view leaves it; the squares looked in; and what would make the window's groups others.
import type { Box } from './walk-homes';

/** The window reaches this share of the view past each of its edges, and it is looked in again where the view's sides are this many
 * times those it was made for, or one such share of them. */
const SIGHT_MARGIN = 0.25, ZOOM_AGAIN = 1.25;

/** `box` grownBox by `x` m east and west and `y` m north and south. */
export const grownBox = (box: Box, x: number, y: number = x): Box => [box[0] - x, box[1] - y, box[2] + x, box[3] + y];

export class Sight {
  readonly window: Box;
  private readonly wide: number;
  private readonly high: number;
  /** The squares (row by row) whose slots' groups may reach the window, and those of them whose ground is not read. */
  squares: number[] = [];
  readonly waiting: number[] = [];
  /** The longest body, m, left out of the window's groups as too short to be drawn. */
  skippedM = -Infinity;

  /** The sight of `view` (m), where bodies `least` m long or more are drawn, `bodiesMost` of them at most; `gen` tells one sight from another. */
  constructor(readonly gen: number, view: Box, readonly least: number, readonly bodiesMost: number) {
    this.wide = view[2] - view[0];
    this.high = view[3] - view[1];
    this.window = grownBox(view, SIGHT_MARGIN * this.wide, SIGHT_MARGIN * this.high);
  }

  /** The area of the view it was made for, m². */
  get areaM2(): number { return this.wide * this.high; }

  /** Whether `view`, `least` and `bodiesMost` ask for other groups than the window holds: the view left it or changed its size much,
   * or a body it left out is now drawn. */
  stale(view: Box, least: number, bodiesMost: number): boolean {
    const w = this.window, out = (side: number, was: number) => side > was * ZOOM_AGAIN || side * ZOOM_AGAIN < was;
    return view[0] < w[0] || view[1] < w[1] || view[2] > w[2] || view[3] > w[3] || out(view[2] - view[0], this.wide) || out(view[3] - view[1], this.high)
      || bodiesMost !== this.bodiesMost || least <= this.skippedM;
  }
}
