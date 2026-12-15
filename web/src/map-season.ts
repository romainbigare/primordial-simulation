// The one season on the screen (docs/handover.md 8.5, idea 3). The screen is composed from the plates of the version shown; the version pending is drawn
// aside and is a mirror of the screen: it wants the plates the screen reads, each cell's sources, and the roots. It fades in once it holds them all.
// Which version begins next, and whether a screen shows no month but its own, are the pure rules here (no GPU, no DOM), so a test drives them.
import { across } from './ground-types';
import type { Screen } from './plate-choice';
import { choose, cover } from './plate-choice';
import { type Field, type FieldCell, drawCells, readsOf } from './plate-focus';
import { type Grid, type PlateAt, parentOf } from './plate-grid';
import { placeKey } from './plate-store';

/** The root plates: the plates of the coarsest depth, which every cell's chain of coarser plates ends at. */
export function rootPlates(g: Grid): PlateAt[] {
  const depth = g.meta.depths[0], [nx, ny] = across(g.meta, g.map, depth), out: PlateAt[] = [];
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) out.push({ depth, x, y });
  return out;
}

/** The places the pending version is to hold, its mirror: the plates the screen composes from now (each field cell's chain, `drawCells`: the nearest plate the shown version holds at each of its depths), every plate above them down to the roots (a plate with a gap above it is no source,
 * `sourceOf`: the version swapped in alone must read what the screen read) and the roots. The version shown spares a larger
 * set from eviction (`fieldReads`: every plate its field can read, now or once in focus); those it does not compose from are drawn of the new version afterwards, in rank order, like any plate. So the mirror is what a fade needs, and
 * two versions of it fit in the slots (a version pending beside the version shown). */
export function mirrorOf(g: Grid, field: Field | null, slotOf: (p: PlateAt) => number | null): PlateAt[] {
  const seen = new Set<number>(), out: PlateAt[] = [], first = g.meta.depths[0];
  const chains = field ? drawCells(g, field, slotOf).flatMap(c => c.chain.map(l => l.at).filter((at): at is PlateAt => at !== null)) : [];
  for (const plate of [...chains, ...rootPlates(g)]) {
    for (let at = plate; at.depth >= first && !seen.has(placeKey(at)); at = parentOf(at)) { seen.add(placeKey(at)); out.push(at); }
  }
  return out;
}

/** Whether the pending version can show: with a version shown, it holds every place of its mirror (`has`); with none yet, the first picture covers the screen at most one level too soft. */
export function mirrorHeld(g: Grid, sc: Screen, shown: boolean, mirror: PlateAt[], has: (p: PlateAt) => boolean, slotOf: (p: PlateAt) => number | null): boolean {
  if (shown) return mirror.every(has);
  const c = cover(g, sc, choose(g, sc, slotOf));
  return c.uncoveredPx === 0 && c.softPx[2] + c.softPx[3] === 0;
}

/** Which version begins next: a look the player asked for, at once, in place of one being drawn; else, where none is pending, the month that came (the months between are skipped), and only then
 * the squares an event swept (a month is never held back by catch-ups: each begins only where none is pending, and the month goes first). */
export type Due = 'look' | 'season' | 'box' | null;
export function dueNext(a: { current: boolean; lookChanged: boolean; pending: boolean; seasonDue: boolean; swept: boolean }): Due {
  if (!a.current) return 'season';
  if (a.lookChanged) return 'look';
  if (a.pending) return null;
  return a.seasonDue ? 'season' : a.swept ? 'box' : null;
}

/** Whether the versions need a frame: one pending or fading is drawn on, and one that is due (a season came, a look changed, squares were swept) is begun by `refresh`, which runs in a frame. */
export function versionWantsFrame(a: { pending: boolean; fading: boolean; due: boolean }): boolean { return a.pending || a.fading || a.due; }

/** How many sources of the cells are not of the version they are composed for: a plate they read (`readsOf`, as `slotOf` names the plates) that is `behind` it. The screen shows one month where this is 0 for the version shown, and, while a fade runs, for the pending one in its cells. */
export function strays(g: Grid, cells: FieldCell[], slotOf: (p: PlateAt) => number | null, behind: (slot: number) => boolean): number {
  let n = 0;
  for (const c of cells) for (const s of readsOf(g, c, slotOf)) if (s.slot >= 0 && behind(s.slot)) n++;
  return n;
}
