// Where the live map's herds stand, on the CPU, for what the page draws about them by hand (herd-badges.ts) and for the Animals
// panel's Find (animals-panel.ts): the groups of the walk's timetable (walk-timetable.ts), the same ones the GPU draws the animals
// from (creatures.ts), at the real time asked, so a badge sits on the animals it marks. A herd here is a group: its square, its
// members now, the animal it is drawn as, its home and how far it spreads. A square whose groups are not made on its ground (out of
// sight) is marked by its slots: one herd of each of their animals, on dry ground of the square.
import type { Timetable } from './walk-timetable';
import type { WalkGroup } from './walk-group';
import type { SquareSlot } from './herds';
import { r2 } from './walk-seed';

/** How many points of a square a slot's mark tries for dry ground before it stands at the square's middle. */
const DRY_TRIES = 16;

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
 * sight), else its slots' (`slotHerds`), on a point `dry` says is dry (x, y m from the map's corner). Far off a square is less than
 * a mark across, and the groups of every square, with their ways, would hold the whole map's animals in the page's memory. */
export function marksOfSquare(table: Timetable, sx: number, sy: number, dry: (x: number, y: number) => boolean): Herd[] {
  if (table.madeOnGround(sx, sy)) return herdsOfSquare(table, sx, sy);
  const slots = table.table.bySquare.get(sy * table.w + sx) ?? [];
  return slots.length ? slotHerds(slots, dryHome(sx, sy, table.cellM, dry)) : [];
}

/** The herds of a square's `slots` without their groups, at `home` (m from the square's corner): one of each of a slot's two
 * animals, its members split by the pick's share (the first whole members, never more than its share). */
function slotHerds(slots: SquareSlot[], home: [number, number]): Herd[] {
  return slots.flatMap(s => {
    const first = Math.floor(s.is * s.share), parts: [number, number, number][] = [[s.first, first, s.shapes[0]], [s.second, s.is - first, s.shapes[1]]];
    return parts.filter(([, n]) => n > 0).map(([animal, members, shape]): Herd => ({ sx: s.sx, sy: s.sy, members, animal, length: s.adultM * shape, home, radius: 0, ways: { range: s.range }, group: null }));
  });
}

/** Where the marks of square (`sx`, `sy`, of `cellM` m) stand, m from its corner: its middle where `dry`, else the first dry point
 * of the R2 sequence over it (the takers live on its dry ground; the sequence is fixed, so the mark does not jump), else its middle. */
function dryHome(sx: number, sy: number, cellM: number, dry: (x: number, y: number) => boolean): [number, number] {
  for (let j = 0; j <= DRY_TRIES; j++) {
    const [u, v] = j === 0 ? [0.5, 0.5] : r2(j, [0.5, 0.5]);
    if (dry((sx + u) * cellM, (sy + v) * cellM)) return [u * cellM, v * cellM];
  }
  return [cellM / 2, cellM / 2];
}

/** The herds of the timetable `table` on a map of `w` x `h` squares: every group of every square that holds takers. */
export function herdsOf(table: Timetable, w: number, h: number): Herd[] {
  return Array.from({ length: w * h }, (_, i) => herdsOfSquare(table, i % w, Math.floor(i / w))).flat();
}

/** Where herd `d`'s middle stands at the page's real time `ms` (performance's ms), m from the map's corner (squares of `cellM` m). */
export function herdAt(d: Herd, ms: number, cellM: number): [number, number] {
  return d.group ? d.group.middleAt(ms / 1000) : [d.sx * cellM + d.home[0], d.sy * cellM + d.home[1]];
}
