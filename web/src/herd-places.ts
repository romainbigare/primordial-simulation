// Where the live map's herds stand, on the CPU, for what the page draws about them by hand (herd-badges.ts) and for the Animals
// panel's Find (animals-panel.ts): the groups of the walk's timetable (walk-timetable.ts), the same ones the GPU draws the animals
// from (creatures.ts), at the real time asked, so a badge sits on the animals it marks. A herd here is a group: its square, slot
// and place among the slot's groups, its members now, the animal it is drawn as, its home and how far it spreads.
import type { Timetable } from './walk-timetable';
import type { WalkGroup } from './walk-group';

/** A herd of the live map: its square (x, y), the slot's row and its rank among the slot's groups, its members now and those the
 * draw holds (of both frames), the animal it is drawn as (one of the two animal-form.ts `pickOf` gives its slot; -1 none baked), its
 * adults' body length, m, its home, m from its square's corner (x east, y south), how wide its members spread, m, the radius of its
 * range, and the group the timetable walks it by. */
export interface Herd { sx: number; sy: number; slot: number; rank: number; members: number; drawn: number; animal: number; length: number; home: [number, number]; radius: number; ways: { range: number }; group: WalkGroup }

/** The herds of the square (`sx`, `sy`) of the timetable `table`: every group of it that holds takers. */
export function herdsOfSquare(table: Timetable, sx: number, sy: number): Herd[] {
  return table.groupsIn(sx, sy).map(g => {
    const s = g.spec, size = s.size;
    const drawn = Math.min(size, g.census.most), members = Math.min(size, g.census.shown);
    return { sx, sy, slot: s.slot, rank: s.index, members, drawn, animal: s.animal, length: s.adultM, home: [g.home[0] - sx * s.side, g.home[1] - sy * s.side], radius: g.reachM, ways: { range: s.range }, group: g };
  });
}

/** The herds of the timetable `table` on a map of `w` x `h` squares: every group of every square that holds takers. */
export function herdsOf(table: Timetable, w: number, h: number): Herd[] {
  return Array.from({ length: w * h }, (_, i) => herdsOfSquare(table, i % w, Math.floor(i / w))).flat();
}

/** Where herd `d`'s middle stands at the page's real time `ms` (performance's ms), m from the map's corner. */
export function herdAt(d: Herd, ms: number): [number, number] { return d.group.middleAt(ms / 1000); }
