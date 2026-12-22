// The one season on the screen (docs/handover.md 8.5, idea 3). The screen is composed from the plates of the version shown; the version pending is drawn
// aside and is a mirror of the screen: it wants the plates the screen reads, each cell's sources, and the roots. It fades in once it holds them all.
// Which version begins next, and whether a screen shows no month but its own, are the pure rules here (no GPU, no DOM), so a test drives them.
import { across } from './ground-types';
import type { Screen } from './plate-choice';
import { choose, cover, windowOf } from './plate-choice';
import { type Field, type FieldCell, readsOf } from './plate-focus';
import { type Grid, type PlateAt } from './plate-grid';
import { placeKey } from './plate-store';

/** The root plates: the plates of the coarsest depth, which every cell's chain of coarser plates ends at. */
export function rootPlates(g: Grid): PlateAt[] {
  const depth = g.meta.depths[0], [nx, ny] = across(g.meta, g.map, depth), out: PlateAt[] = [];
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) out.push({ depth, x, y });
  return out;
}

/** Focus publishes a new field on each step. Planning and commit checks share its immutable
 * list of places, while readiness is checked against the current slots every time. */
const mirrors = new WeakMap<Field, { grid: Grid; places: readonly PlateAt[] }>();

/** The places the pending version is to hold, its mirror: for each field cell, the window (`windowOf`) of the depth its pixels read now (`top`, the chain's first plate) and of the depth of its source in the version shown, and the roots. Each window is whole plates of the place, so in the version
 * swapped in alone every cell has a source as deep as it had, and a chain with no stand-in for a plate it lacked. The version shown spares a larger set from eviction (`fieldReads`: every plate its field can read, now or once in focus); those the mirror
 * does not hold are drawn of the new version afterwards, in rank order, like any plate. So the mirror is what a fade needs, and two versions of it fit in the slots (a version pending beside the version shown). */
export function mirrorOf(g: Grid, field: Field | null): readonly PlateAt[] {
  if (!field) return rootPlates(g);
  const cached = mirrors.get(field);
  if (cached?.grid === g) return cached.places;
  const seen = new Set<number>(), out: PlateAt[] = [];
  const add = (at: PlateAt) => {
    const key = placeKey(at);
    if (!seen.has(key)) { seen.add(key); out.push(at); }
  };
  for (const c of field.cells) {
    windowOf(g, c.at, c.top).forEach(add);
    const source = c.resident.at!.depth;
    if (source !== c.top) windowOf(g, c.at, source).forEach(add);
  }
  rootPlates(g).forEach(add);
  mirrors.set(field, { grid: g, places: out });
  return out;
}

/** Restrict both versions to places they share while they blend. */
export function sharedSlot(shown: (p: PlateAt) => number | null, pending: (p: PlateAt) => number | null): (p: PlateAt) => number | null {
  return p => pending(p) === null ? null : shown(p);
}

/** Whether the pending version can show: with a version shown, it holds every place of its mirror (`has`); with none yet, the first picture covers the screen at most one level too soft. */
export function mirrorHeld(g: Grid, sc: Screen, shown: boolean, mirror: readonly PlateAt[], has: (p: PlateAt) => boolean, slotOf: (p: PlateAt) => number | null): boolean {
  if (shown) return mirror.every(has);
  const c = cover(g, sc, choose(g, sc, slotOf));
  return c.uncoveredPx === 0 && c.softPx[2] + c.softPx[3] === 0;
}

/** The longest what the player looks at comes before a month, ms. */
export const MONTH_WAIT_MS = 10_000;
/** Whether it is a month's turn to be drawn: the screen is sharp (what the player looks at comes first), or the version shown has been behind the world for longer than `MONTH_WAIT_MS` (`waitedMs`, map-version.ts `waited`: then the month comes first). */
export function monthTurn(sharp: boolean, waitedMs: number): boolean { return sharp || waitedMs > MONTH_WAIT_MS; }

/** Which version begins next: the first, at once; a look the player asked for, at once, in place of one being drawn; else, where none is pending, the month that came, on its turn (`turn`, `monthTurn`; the months between are skipped), and
 * the squares an event swept, on a month's turn or not (a month goes first where both can begin). */
export type Due = 'look' | 'season' | 'box' | null;
export function dueNext(a: { current: boolean; lookChanged: boolean; pending: boolean; seasonDue: boolean; turn: boolean; swept: boolean }): Due {
  if (!a.current) return 'season';
  if (a.lookChanged) return 'look';
  if (a.pending) return null;
  return a.seasonDue && a.turn ? 'season' : a.swept ? 'box' : null;
}

/** Whether the versions need a frame: one pending or fading is drawn on, and one that is due (a season came, a look changed, squares were swept) is begun by `refresh`, which runs in a frame. */
export function versionWantsFrame(a: { pending: boolean; fading: boolean; due: boolean }): boolean { return a.pending || a.fading || a.due; }

/** How many sources of the cells are not of the version they are composed for: a plate they read (`readsOf`, as `slotOf` names the plates) that is `behind` it. The screen shows one month where this is 0 for the version shown, and, while a fade runs, for the pending one in its cells. */
export function strays(g: Grid, cells: FieldCell[], slotOf: (p: PlateAt) => number | null, behind: (slot: number) => boolean): number {
  let n = 0;
  for (const c of cells) for (const s of readsOf(g, c, slotOf)) if (s.slot >= 0 && behind(s.slot)) n++;
  return n;
}
