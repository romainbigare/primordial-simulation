// Where the live map's herds stand, on the CPU, for what the page draws about them by hand (herd-set.ts) and for the Animals
// panel's Find (animals-panel.ts): the groups of the walk's timetable (walk-timetable.ts), the same ones the GPU draws the animals
// from (walk-source.ts), at the real time asked, so a badge sits on the animals it marks. A herd here is a group: its square, its
// members now, the animal it is drawn as, its home and how far it spreads. The members of a square in no group that exists (out
// of view, or too small to draw) are marked by their slots: one herd of each of their animals, on dry ground of the square.
import { HOME_TRIES, homeTry } from './walk/walk-homes';
import { firstGroupOf } from './walk/walk-lots';
import type { Timetable } from './walk/walk-timetable';
import type { WalkGroup } from './walk/walk-group';
import { CellBox, TakerCell, bodiesPickOf, indexOf, members } from './herds';
import type { SquareSlot } from './herd-cells';
import { TakerCells, slotRows } from './herd-cells';
import { split } from './kills';
import { HERD_SLOTS } from './layout';
import { lengthOf } from './animal-form';
import { r2, unit } from './seed';
import type { GroundPoint } from './ground';

/** How many points of a square a slot's mark tries for dry ground. */
const DRY_TRIES = 16;

/** A herd of the live map: the cell of the takers it belongs to, its square (x, y), its members now, the animal it is drawn as (one of the two animal-form.ts `pickOf` gives
 * its slot; -1 none baked), its adults' body length, m, its home, m from its square's corner (x east, y south), how wide its members
 * spread, m, the radius of its range, and the group the timetable walks it by (none: a slot's herd of a square out of sight, which
 * stands at its home). */
export interface Herd { cell: number; sx: number; sy: number; members: number; animal: number; length: number; home: [number, number]; radius: number; ways: { range: number }; group: WalkGroup | null }

/** The herds of the square (`sx`, `sy`) of the timetable `table`: every group of it that exists on its ground read. */
function herdsOfSquare(table: Timetable, sx: number, sy: number, cell: number): Herd[] {
  return table.heldIn(sx, sy).map(g => {
    const s = g.spec;
    return { cell, sx, sy, members: Math.min(s.size, g.census.shown), animal: s.animal, length: s.adultM, home: [g.home[0] - sx * s.side, g.home[1] - sy * s.side], radius: g.reachM, ways: { range: s.range }, group: g };
  });
}

/** The herds the marks show of square (`sx`, `sy`) of the cell `cell`: its groups that exist (those a view looks at), and for the members
 * of each slot in none, its animals (`slotHerds`), on its dry ground of the ground read (`ground`, x, y m from the map's corner; where it
 * reads none, the square's own standing liquid, `wetSquare`, says). So the members of the square are in its marks, and no group is made
 * for a mark. */
export function marksOfSquare(table: Timetable, sx: number, sy: number, cell: number, ground: (x: number, y: number) => GroundPoint | null, wetSquare: boolean): Herd[] {
  const groups = herdsOfSquare(table, sx, sy, cell), slots = squareMarks(table, sx, sy, cell);
  const held = new Map<number, number>();
  for (const d of groups) held.set(d.group!.spec.slot, (held.get(d.group!.spec.slot) ?? 0) + d.members);
  const homeOf = (s: Mark, first: boolean) => dryHome(s, firstGroupOf(s, first), table.cellM, ground, wetSquare);
  return [...groups, ...slots.flatMap(s => slotHerds(s, s.is - (held.get(s.row) ?? 0), homeOf, cell))];
}

/** What a mark reads of a slot of a square: the square, the slot's row, its members there now, what they are drawn as and how long, and
 * the radius of its range. */
type Mark = Pick<SquareSlot, 'sx' | 'sy' | 'row' | 'is' | 'first' | 'second' | 'share' | 'shapes' | 'adultM' | 'range'>;

/** The rows of each cell's slots (herd-cells.ts `slotRows`) of a frame of cells, once for all its squares. */
const rows = new WeakMap<TakerCells, Map<number, ReturnType<typeof slotRows>>>();

function rowsFor(cells: TakerCells, cell: number, now: TakerCell): ReturnType<typeof slotRows> {
  const kept = rows.get(cells) ?? rows.set(cells, new Map()).get(cells)!;
  return kept.get(cell) ?? kept.set(cell, slotRows(indexOf(cells.readings.before.takers).cells.get(cell), now, HERD_SLOTS)).get(cell)!;
}

/** The slots of square (`sx`, `sy`) of cell `cell` as the marks read them: from the cell's records, so no cell is made for a mark. */
function squareMarks(table: Timetable, sx: number, sy: number, cell: number): Mark[] {
  const b = indexOf(table.cells.readings.now.takers).cells.get(cell);
  if (!b) return [];
  const [west, north] = [Math.round(b.west), Math.round(b.north)], across = Math.round(b.east) - west, squares = across * (Math.round(b.south) - north);
  const j = (sy - north) * across + (sx - west);
  return rowsFor(table.cells, cell, b).flatMap(({ row, q }): Mark[] => {
    const is = q && row >= 0 ? split(members(q), squares, j) : 0, pick = is > 0 ? bodiesPickOf(q!) : null;
    return pick ? [{ sx, sy, row, is, first: pick.first, second: pick.second, share: pick.share, shapes: pick.shapes, adultM: lengthOf(q!.adultKg), range: Math.min(q!.roamM, table.cellM / 2) }] : [];
  });
}

/** The herds of `left` members of slot `s` in no group: one of each of its animals, the members split by the pick's share where
 * both are (the first whole members, never more than its share), each at the home `homeOf` gives (none: no herd). */
function slotHerds(s: Mark, left: number, homeOf: (s: Mark, first: boolean) => [number, number] | null, cell: number): Herd[] {
  const parts: [number, number, boolean][] = [[s.first, s.shapes[0], true], [s.second, s.shapes[1], false]];
  const first = Math.floor(left * s.share), members = [first, left - first];
  return parts.flatMap(([animal, shape, isFirst], i): Herd[] => {
    const home = members[i] > 0 ? homeOf(s, isFirst) : null;
    return home ? [{ cell, sx: s.sx, sy: s.sy, members: members[i], animal, length: s.adultM * shape, home, radius: 0, ways: { range: s.range }, group: null }] : [];
  });
}

/** Where the marks of slot `s` stand, m from its square's corner: where its group `k` has its home (walk-homes.ts `homeTry`), at
 * the first try whose ground is dry (a pond's shore is drawn wider than its level reaches; where the ground is not read, the square's
 * standing liquid, `wetSquare`, decides for all its points), else none: as the walk makes no group with no dry home (`firstHome`), so
 * near no animal is drawn there, no mark is either. A mark so stands where its bodies will, and a tap on it flies to them. */
function dryHome(s: Mark, k: number, cellM: number, ground: (x: number, y: number) => GroundPoint | null, wetSquare: boolean): [number, number] | null {
  for (let j = 0; j < HOME_TRIES; j++) {
    const [x, y] = homeTry(s, k, j, cellM), g = ground(x, y);
    if (g ? !g.ponded : !wetSquare) return [x - s.sx * cellM, y - s.sy * cellM];
  }
  return null;
}

/** Whether the herds `a` and `b` are the same in everything a layout of signs and a tap on them read (the groups are the same objects): a layout
 * made of one stands for the other. */
export function sameHerds(a: Herd[], b: Herd[]): boolean {
  return a.length === b.length && a.every((d, i) => {
    const e = b[i];
    return d.cell === e.cell && d.sx === e.sx && d.sy === e.sy && d.members === e.members && d.animal === e.animal && d.length === e.length && d.radius === e.radius && d.group === e.group && d.home[0] === e.home[0] && d.home[1] === e.home[1];
  });
}

/** Where herd `d`'s middle stands at the page's real time `ms` (performance's ms), m from the map's corner (squares of `cellM` m): at its
 * home while its group has no plan for the bout yet (`WalkGroup.settle`: a frame plans as many as its budget allows). */
export function herdAt(d: Herd, ms: number, cellM: number): [number, number] {
  return d.group?.settle(ms / 1000) ? d.group.middleAt(ms / 1000) : [d.sx * cellM + d.home[0], d.sy * cellM + d.home[1]];
}

/** Where the bodies of herd `d` are at the page's real time `ms` (performance's ms), m from the map's corner, and whether that is final: the
 * middle of its group where it has one; else of the first group drawn as its animal of a slot of the walk in the square of `squares` nearest
 * the herd's mark that has one (of several slots there, the one whose home is nearest the mark: a slot's mark stands at it), else the mark's
 * own place. Final where the ground of that group is read, so it will not move. */
export function bodiesOf(table: Timetable, d: Herd, squares: [number, number][], ms: number, cellM: number): { at: [number, number]; made: boolean } {
  if (d.group) return { at: herdAt(d, ms, cellM), made: true };
  const mark: [number, number] = [d.sx * cellM + d.home[0], d.sy * cellM + d.home[1]];
  const away = ([sx, sy]: [number, number]): number => Math.hypot(sx - d.sx, sy - d.sy);
  for (const [sx, sy] of [...squares].sort((a, b) => away(a) - away(b))) {
    let best: WalkGroup | null = null, near = Infinity;
    for (const s of table.cells.square(sy * table.w + sx)) {
      if (s.first !== d.animal && s.second !== d.animal) continue;
      const g = table.group(s, firstGroupOf(s, s.first === d.animal));
      const far = g?.spec.animal === d.animal ? Math.hypot(g.home[0] - mark[0], g.home[1] - mark[1]) : Infinity;
      if (far < near) { best = g; near = far; }
    }
    if (!best) continue;
    const t = ms / 1000;
    return { at: best.settle(t) ? best.middleAt(t) : best.home, made: table.readable(sx, sy) };
  }
  return { at: mark, made: false };
}

/** The streams of a cell's slot the first place of its herd is drawn from (seed.ts `unit`). */
const SHIFT_STREAMS = [41, 42];

/** Where the sign of slot `slot` of cell `c` stands: the square (x, y) of the map and the point in it (m from its corner). It is the first point
 * of the R2 sequence over the cell's squares, from a shift the cell and slot seed, that no standing liquid of the squares `wet` (a byte each, on
 * a map `w` squares across; none: dry) covers, else the sequence's first point; so the point never moves and the herd is never in the sea. */
export function cellPoint(c: CellBox, slot: number, wet: Uint8Array | null, w: number, cellM: number): { at: [number, number]; home: [number, number] } {
  const west = Math.round(c.west), north = Math.round(c.north), across = Math.max(Math.round(c.east) - west, 1), down = Math.max(Math.round(c.south) - north, 1);
  const shift: [number, number] = [unit(c.cell, slot, SHIFT_STREAMS[0]), unit(c.cell, slot, SHIFT_STREAMS[1])];
  let home: [number, number] = [0, 0], at: [number, number] = [west, north];
  for (let j = 0; j <= DRY_TRIES; j++) {
    const [u, v] = r2(j, shift), x = u * across, y = v * down, sx = west + Math.floor(x), sy = north + Math.floor(y);
    const dry = !wet || !wet[sy * w + sx];
    if (j === 0 || dry) { at = [sx, sy]; home = [(x - Math.floor(x)) * cellM, (y - Math.floor(y)) * cellM]; }
    if (dry) break;
  }
  return { at, home };
}

/** The herds of the cells `cells` of the takers alone, for the signs to show before any ground is read or any group made: of each slot, one
 * herd of each animal it is drawn as, whole in the point of its cell the slot's sign stands at (`cellPoint`). Its members are the slot's,
 * whole, its radius none, its group none. */
export function coarseHerds(cells: TakerCell[], wet: Uint8Array | null, w: number, cellM: number): Herd[] {
  const out: Herd[] = [];
  for (const c of cells) {
    for (const s of c.slots) {
      const members = Math.floor(s.adults + s.young), adultKg = s.adultKg, pick = members > 0 ? bodiesPickOf(s) : null;
      if (!pick) continue;
      const { at, home } = cellPoint(c, s.slot, wet, w, cellM);
      const parts: [number, number][] = [[pick.first, pick.shapes[0]], [pick.second, pick.shapes[1]]];
      const first = pick.first === pick.second ? members : Math.floor(members * pick.share), counts = [first, members - first];
      parts.forEach(([animal, shape], i) => {
        if (counts[i] > 0) out.push({ cell: c.cell, sx: at[0], sy: at[1], members: counts[i], animal, length: lengthOf(adultKg) * shape, home, radius: 0, ways: { range: Math.min(s.roamM, cellM / 2) }, group: null });
      });
    }
  }
  return out;
}
