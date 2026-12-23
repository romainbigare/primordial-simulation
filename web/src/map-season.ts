// The one season on the screen (docs/handover.md 8.5, idea 3). The screen is composed from the plates of the version shown; the version pending is drawn
// aside and fades in once it holds its mirror. A version of the whole map mirrors the screen: it wants the plates the screen reads, each cell's sources, and the roots. A version of places
// wants only the plates the screen's pixels read now under its boxes: the rest of the picture stays as it is.
// Which version begins next, and whether a screen shows no month but its own, are the pure rules here (no GPU, no DOM), so a test drives them.
import { across } from './ground-types';
import type { Screen } from './plate-choice';
import { choose, cover, windowOf } from './plate-choice';
import { type Field, type FieldCell, drawCells, readsOf } from './plate-focus';
import { type Grid, type PlateAt, type Squares, groundRect, overlaps } from './plate-grid';
import type { Of } from './map-version';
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

/** The mirror of a version of the places `boxes`: the plates the pixels of the field's cells read now (the chain between the cell's levels, `slotOf` naming the plates held) whose ground reaches a box, the finest first. The coarser plates under the boxes are
 * not waited for: they show on till drawn anew (plate-store.ts `outdate`). */
export function placeMirror(g: Grid, field: Field | null, slotOf: (p: PlateAt) => number | null, boxes: readonly Squares[]): readonly PlateAt[] {
  if (!field) return [];
  const found = new Map<number, PlateAt>();
  for (const c of drawCells(g, field, slotOf)) for (let i = 0; i <= c.top - c.bottom && i < c.chain.length; i++) {
    const at = c.chain[i].at;
    if (at && boxes.some(box => overlaps(groundRect(g, at), box))) found.set(placeKey(at), at);
  }
  return [...found.values()].sort((a, b) => b.depth - a.depth);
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

/** Which version begins next, in this order: the first, at once; a look the player asked for, at once, in place of one being drawn; what the player's hand did (`hand`), at once, also in place of a season or an event's version still drawn aside
 * (`pending`, not `fading`), but not of a season that has waited its longest (`late`: it must come); then, where none is pending, the season that came, on its turn (`turn`, `monthTurn`; the months between are skipped); then what events of the world swept (`events`). */
export function dueNext(a: { current: boolean; lookChanged: boolean; pending: Of | null; fading: boolean; late: boolean; seasonDue: boolean; turn: boolean; hand: boolean; events: boolean }): Of | null {
  if (!a.current) return 'season';
  if (a.lookChanged) return 'look';
  // (A season that has waited its longest goes before the hand's next, or boots that keep falling would hold it back for ever.)
  const must = a.late && a.seasonDue;
  if (a.hand && (a.pending === null ? !must : !a.fading && (a.pending === 'event' || (a.pending === 'season' && !a.late)))) return 'hand';
  if (a.pending) return null;
  if (a.seasonDue && a.turn) return 'season';
  return a.events ? 'event' : null;
}

/** Whether the versions need a frame: one pending or fading is drawn on, and one that is due (a season came, a look changed, places changed) is begun by `refresh`, which runs in a frame. */
export function versionWantsFrame(a: { pending: boolean; fading: boolean; due: boolean }): boolean { return a.pending || a.fading || a.due; }

/** How many sources of the cells are not of the version they are composed for: a plate they read (`readsOf`, as `slotOf` names the plates) that is `behind` it. The screen shows one month where this is 0 for the version shown, and, while a fade runs, for the pending one in its cells. */
export function strays(g: Grid, cells: FieldCell[], slotOf: (p: PlateAt) => number | null, behind: (slot: number) => boolean): number {
  let n = 0;
  for (const c of cells) for (const s of readsOf(g, c, slotOf)) if (s.slot >= 0 && behind(s.slot)) n++;
  return n;
}
