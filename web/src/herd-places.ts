// Where the live map's herds stand, on the CPU, for what the page draws about them by hand (herd-badges.ts) and for the Animals
// panel's Find (animals-panel.ts): the groups of the walk's timetable (walk-timetable.ts), the same ones the GPU draws the animals
// from (creatures.ts), at the real time asked, so a badge sits on the animals it marks. A herd here is a group: its square, its
// members now, the animal it is drawn as, its home and how far it spreads. A square whose groups are not made on its ground (out of
// sight) is marked by its slots: one herd of each of their animals, at the square's middle.
import type { Timetable } from './walk-timetable';
import type { WalkGroup } from './walk-group';
import type { SquareSlot } from './herds';

/** A herd of the live map: its square (x, y), its members now, the animal it is drawn as (one of the two animal-form.ts `pickOf` gives
 * its slot; -1 none baked), its adults' body length, m, its home, m from its square's corner (x east, y south), how wide its members
 * spread, m, the radius of its range, and the group the timetable walks it by (none: a slot's herd of a square out of sight, which
 * stands at its home). */
export interface Herd { sx: number; sy: number; members: number; animal: number; length: number; home: [number, number]; radius: number; ways: { range: number }; group: WalkGroup | null }

/** The herds of the square (`sx`, `sy`) of the timetable `table`: every group of it that holds takers. */
export function herdsOfSquare(table: Timetable, sx: number, sy: number): Herd[] {
  return table.groupsIn(sx, sy).map(g => {
    const s = g.spec;
    return { sx, sy, members: Math.min(s.size, g.census.shown), animal: s.animal, length: s.adultM, home: [g.home[0] - sx * s.side, g.home[1] - sy * s.side], radius: g.reachM, ways: { range: s.range }, group: g };
  });
}

/** The herds the marks show of square (`sx`, `sy`): its groups where the timetable made them on the ground read (the squares in
 * sight), else its slots' (`slotHerds`). Far off a square is less than a mark across, and the groups of every square, with their
 * ways, would hold the whole map's animals in the page's memory. */
export function marksOfSquare(table: Timetable, sx: number, sy: number): Herd[] {
  return table.madeOnGround(sx, sy) ? herdsOfSquare(table, sx, sy) : slotHerds(table.table.bySquare.get(sy * table.w + sx) ?? [], table.cellM);
}

/** The herds of a square's `slots` (squares of `cellM` m) without their groups: one of each of a slot's two animals, its members
 * split by the pick's share (the first whole members, never more than its share), at the square's middle. */
function slotHerds(slots: SquareSlot[], cellM: number): Herd[] {
  return slots.flatMap(s => {
    const first = Math.floor(s.is * s.share), parts: [number, number, number][] = [[s.first, first, s.shapes[0]], [s.second, s.is - first, s.shapes[1]]];
    return parts.filter(([, n]) => n > 0).map(([animal, members, shape]): Herd => ({ sx: s.sx, sy: s.sy, members, animal, length: s.adultM * shape, home: [cellM / 2, cellM / 2], radius: 0, ways: { range: s.range }, group: null }));
  });
}

/** The herds of the timetable `table` on a map of `w` x `h` squares: every group of every square that holds takers. */
export function herdsOf(table: Timetable, w: number, h: number): Herd[] {
  return Array.from({ length: w * h }, (_, i) => herdsOfSquare(table, i % w, Math.floor(i / w))).flat();
}

/** Where herd `d`'s middle stands at the page's real time `ms` (performance's ms), m from the map's corner (squares of `cellM` m). */
export function herdAt(d: Herd, ms: number, cellM: number): [number, number] {
  return d.group ? d.group.middleAt(ms / 1000) : [d.sx * cellM + d.home[0], d.sy * cellM + d.home[1]];
}
