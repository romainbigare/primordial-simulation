// The one month on the screen (docs/handover.md 8.5, idea 3). The screen is composed from the plates of the version shown; the version pending is drawn
// aside and is a mirror of the screen: it wants the plates the screen reads, each cell's sources, and the base. It fades in once it holds them all.
// Which version begins next, and whether a screen shows no month but its own, are the pure rules here (no GPU, no DOM), so a test drives them.
import { across } from './ground-types';
import type { Cell, Screen, Source } from './plate-choice';
import { choose, cover } from './plate-choice';
import { type Grid, type PlateAt, isBase } from './plate-grid';
import { placeKey } from './plate-store';

/** Every plate of the base: all of the coarsest depths `isBase` names. */
export function basePlates(g: Grid): PlateAt[] {
  const out: PlateAt[] = [];
  for (let depth = g.meta.depths[0]; isBase(g, { depth, x: 0, y: 0 }); depth++) {
    const [nx, ny] = across(g.meta, g.map, depth);
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) out.push({ depth, x, y });
  }
  return out;
}

/** The sources a cell reads: the fine one unless the coarse one has all the weight, the coarse one where it has some, and its edge. */
function readsOf(c: Cell): Source[] { return [...(c.mix < 1 ? [c.fine] : []), ...(c.mix > 0 ? [c.coarse] : []), c.edge]; }

/** The places the cells read their pictures from: the fine and coarse sources, and the edge the cell feathers into (each place once, in the order of the cells). */
export function sourcesOf(cells: Cell[]): PlateAt[] {
  const seen = new Set<number>(), out: PlateAt[] = [];
  for (const c of cells) for (const s of readsOf(c)) if (s.at && !seen.has(placeKey(s.at))) { seen.add(placeKey(s.at)); out.push(s.at); }
  return out;
}

/** The places the pending version is to hold: those the screen shown reads (`cells`) and the base. */
export function mirrorOf(g: Grid, cells: Cell[]): PlateAt[] {
  const seen = new Set<number>(), out: PlateAt[] = [];
  for (const at of [...sourcesOf(cells), ...basePlates(g)]) if (!seen.has(placeKey(at))) { seen.add(placeKey(at)); out.push(at); }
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
export type Due = 'look' | 'month' | 'box' | null;
export function dueNext(a: { current: boolean; lookChanged: boolean; pending: boolean; monthDue: boolean; swept: boolean }): Due {
  if (!a.current) return 'month';
  if (a.lookChanged) return 'look';
  if (a.pending) return null;
  return a.monthDue ? 'month' : a.swept ? 'box' : null;
}

/** How many sources of the cells are not of the version they are composed for: a source with no plate, or one `behind` it. The screen shows one month where this is 0 for the version shown, and, while a fade runs, for the pending one in its cells. */
export function strays(cells: Cell[], behind: (slot: number) => boolean): number {
  let n = 0;
  for (const c of cells) for (const s of readsOf(c)) if (s.slot >= 0 && behind(s.slot)) n++;
  return n;
}
