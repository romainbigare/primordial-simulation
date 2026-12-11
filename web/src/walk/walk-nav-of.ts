// The walk over the page's ground (walk-nav.ts), made from the page's land. Apart from walk-nav-world.ts so the path worker, which reads the ground from a shot (walk-nav-shot.ts), takes nothing of the page with it.
import type { Land } from '../land';
import type { CoverField } from '../canopy';
import { NAV_DEPTH_STEPS } from '../ground';
import { WalkNav } from './walk-nav';
import { coverOf } from './walk-nav-world';

/** The walk over the page's ground (`NavWorld` of `land`: its tiles, flows and floods), the trees' cover read from `field`. */
export function navOf(land: Land, field: () => CoverField | null): WalkNav {
  const t = land.tiles, m = t.map, s = land.samples, { canopy, undergrowth } = coverOf(field, m.cell_m);
  return new WalkNav({
    squares: [m.w, m.h], cellM: m.cell_m, texelM: m.cell_m / 2 ** NAV_DEPTH_STEPS, across: s.across, sampleM: land.sampleM, stepMost: t.meta.step_most, tileSide: t.meta.size, laws: land.laws,
    tile: (x, y, ask) => t.navTile(x, y, ask), pondLevels: () => t.pondLevels, flowAt: k => land.flowAt(k), floodAt: k => land.floodAt(k), field, canopy, undergrowth,
    stamp: () => t.navVersion + land.flowVersion, edits: () => t.navEdits + land.flowVersion,
  });
}
