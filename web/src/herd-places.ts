// Where the live map's herds stand, on the CPU, for what the page draws about them by hand (herd-badges.ts) and for the Animals
// panel's Find (animals-panel.ts): the groups of the walk's timetable (walk-timetable.ts), the same ones the GPU draws the animals
// from (creatures.ts), at the real time asked, so a badge sits on the animals it marks. A herd here is a group: its square, its
// members now, the animal it is drawn as, its home and how far it spreads. The members of a square in no group made on its ground (out
// of sight, or too small to draw) are marked by their slots: one herd of each of their animals, on dry ground of the square.
import type { Timetable } from './walk/walk-timetable';
import type { WalkGroup } from './walk/walk-group';
import type { SquareSlot } from './herds';
import { r2 } from './walk/walk-seed';
import type { GroundPoint } from './ground';

/** How many points of a square a slot's mark tries for dry ground. */
const DRY_TRIES = 16;

/** A herd of the live map: its square (x, y), its members now, the animal it is drawn as (one of the two animal-form.ts `pickOf` gives
 * its slot; -1 none baked), its adults' body length, m, its home, m from its square's corner (x east, y south), how wide its members
 * spread, m, the radius of its range, and the group the timetable walks it by (none: a slot's herd of a square out of sight, which
 * stands at its home). */
export interface Herd { sx: number; sy: number; members: number; animal: number; length: number; home: [number, number]; radius: number; ways: { range: number }; group: WalkGroup | null }

/** The herds of the square (`sx`, `sy`) of the timetable `table`: every group of it that holds takers. */
function herdsOfSquare(table: Timetable, sx: number, sy: number): Herd[] {
  return table.groupsIn(sx, sy).map(g => {
    const s = g.spec;
    return { sx, sy, members: Math.min(s.size, g.census.shown), animal: s.animal, length: s.adultM, home: [g.home[0] - sx * s.side, g.home[1] - sy * s.side], radius: g.reachM, ways: { range: s.range }, group: g };
  });
}

/** The herds the marks show of square (`sx`, `sy`): its groups where the timetable made them on the ground read (the squares in
 * sight; `Timetable.madeDownTo`: as far down as the view draws), and for the members of each slot in no group, its animals shorter
 * than that (`slotHerds`), on its dry ground of the ground read (`ground`, x, y m from the map's corner; none: drawn dry). Far off a
 * square is less than a mark across, and the groups of every square, with their ways, would hold the whole map's animals in the
 * page's memory. So the members of the square are in its marks, whatever the view made of it. */
export function marksOfSquare(table: Timetable, sx: number, sy: number, ground: (x: number, y: number) => GroundPoint | null): Herd[] {
  const least = table.madeDownTo(sx, sy), groups = least < Infinity ? herdsOfSquare(table, sx, sy) : [];
  const slots = table.table.bySquare.get(sy * table.w + sx) ?? [];
  const short = slots.flatMap(s => slotHerds(s, s.is - groups.reduce((a, d) => a + (d.group?.spec.slot === s.row ? d.members : 0), 0), least));
  const home = short.length ? dryHome(sx, sy, table.cellM, ground) : null;
  return home ? [...groups, ...short.map(d => ({ ...d, home }))] : groups;
}

/** The herds of `left` members of slot `s` in no group, at its square's corner (`marksOfSquare` sets their home): one of each of its
 * animals shorter than `least` m, the members split by the pick's share where both are (the first whole members, never more than its
 * share). */
function slotHerds(s: SquareSlot, left: number, least: number): Herd[] {
  const parts = ([[s.first, s.shapes[0]], [s.second, s.shapes[1]]] as [number, number][]).filter(([, shape]) => s.adultM * shape < least);
  const first = parts.length === 2 ? Math.floor(left * s.share) : left, members = [first, left - first];
  return parts.flatMap(([animal, shape], i): Herd[] => (members[i] > 0 ? [{ sx: s.sx, sy: s.sy, members: members[i], animal, length: s.adultM * shape, home: [0, 0], radius: 0, ways: { range: s.range }, group: null }] : []));
}

/** Where the marks of square (`sx`, `sy`, of `cellM` m) stand, m from its corner: its middle where no pond reaches the ground
 * (a pond's shore is drawn wider than its level reaches), else the first such point of the R2 sequence over it (the takers live on
 * its dry ground; the sequence is fixed, so the mark does not jump), else none: as the walk makes no group with no dry home
 * (walk-timetable.ts `homeOf`), so near no animal is drawn there, no mark is either. */
function dryHome(sx: number, sy: number, cellM: number, ground: (x: number, y: number) => GroundPoint | null): [number, number] | null {
  for (let j = 0; j <= DRY_TRIES; j++) {
    const [u, v] = j === 0 ? [0.5, 0.5] : r2(j, [0.5, 0.5]), g = ground((sx + u) * cellM, (sy + v) * cellM);
    if (!g || !g.ponded) return [u * cellM, v * cellM];
  }
  return null;
}

/** Where herd `d`'s middle stands at the page's real time `ms` (performance's ms), m from the map's corner (squares of `cellM` m): at its
 * home while its group has no plan for the bout yet (`WalkGroup.settle`: a frame plans as many as its budget allows). */
export function herdAt(d: Herd, ms: number, cellM: number): [number, number] {
  return d.group?.settle(ms / 1000) ? d.group.middleAt(ms / 1000) : [d.sx * cellM + d.home[0], d.sy * cellM + d.home[1]];
}
