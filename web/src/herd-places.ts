// Where the live map's herds stand, on the CPU, for what the page draws about them by hand (herd-set.ts) and for the Animals
// panel's Find (animals-panel.ts): the groups of the walk's timetable (walk-timetable.ts), the same ones the GPU draws the animals
// from (creatures.ts), at the real time asked, so a badge sits on the animals it marks. A herd here is a group: its square, its
// members now, the animal it is drawn as, its home and how far it spreads. The members of a square in no group made on its ground (out
// of sight, or too small to draw) are marked by their slots: one herd of each of their animals, on dry ground of the square.
import { HOME_TRIES, firstGroupOf, homeTry } from './walk/walk-timetable';
import type { Timetable } from './walk/walk-timetable';
import type { WalkGroup } from './walk/walk-group';
import { SquareSlot, TakerCell, pickOfSlot } from './herds';
import { lengthOf } from './animal-form';
import { r2, unit } from './walk/walk-seed';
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
 * than that (`slotHerds`), on its dry ground of the ground read (`ground`, x, y m from the map's corner; where it reads none, the square's own standing liquid, `wetSquare`, says). Far off a
 * square is less than a mark across, and the groups of every square, with their ways, would hold the whole map's animals in the
 * page's memory. So the members of the square are in its marks, whatever the view made of it. */
export function marksOfSquare(table: Timetable, sx: number, sy: number, ground: (x: number, y: number) => GroundPoint | null, wetSquare: boolean): Herd[] {
  const least = table.madeDownTo(sx, sy), groups = least < Infinity ? herdsOfSquare(table, sx, sy) : [];
  const slots = table.table.bySquare.get(sy * table.w + sx) ?? [];
  const homeOf = (s: SquareSlot, first: boolean) => dryHome(s, firstGroupOf(s, first), table.cellM, ground, wetSquare);
  const short = slots.flatMap(s => slotHerds(s, s.is - groups.reduce((a, d) => a + (d.group?.spec.slot === s.row ? d.members : 0), 0), least, homeOf));
  return [...groups, ...short];
}

/** The herds of `left` members of slot `s` in no group: one of each of its animals shorter than `least` m, the members split by the pick's
 * share where both are (the first whole members, never more than its share), each at the home `homeOf` gives (none: no herd). */
function slotHerds(s: SquareSlot, left: number, least: number, homeOf: (s: SquareSlot, first: boolean) => [number, number] | null): Herd[] {
  const parts = ([[s.first, s.shapes[0], true], [s.second, s.shapes[1], false]] as [number, number, boolean][]).filter(([, shape]) => s.adultM * shape < least);
  const first = parts.length === 2 ? Math.floor(left * s.share) : left, members = [first, left - first];
  return parts.flatMap(([animal, shape, isFirst], i): Herd[] => {
    const home = members[i] > 0 ? homeOf(s, isFirst) : null;
    return home ? [{ sx: s.sx, sy: s.sy, members: members[i], animal, length: s.adultM * shape, home, radius: 0, ways: { range: s.range }, group: null }] : [];
  });
}

/** Where the marks of slot `s` stand, m from its square's corner: where its group `k` will make its home (walk-timetable.ts `homeTry`), at
 * the first try whose ground is dry (a pond's shore is drawn wider than its level reaches; where the ground is not read, the square's
 * standing liquid, `wetSquare`, decides for all its points), else none: as the walk makes no group with no dry home (`Timetable.homeOf`), so
 * near no animal is drawn there, no mark is either. A mark so stands where its bodies will, and a tap on it flies to them. */
function dryHome(s: SquareSlot, k: number, cellM: number, ground: (x: number, y: number) => GroundPoint | null, wetSquare: boolean): [number, number] | null {
  for (let j = 0; j < HOME_TRIES; j++) {
    const [x, y] = homeTry(s, k, j, cellM), g = ground(x, y);
    if (g ? !g.ponded : !wetSquare) return [x - s.sx * cellM, y - s.sy * cellM];
  }
  return null;
}

/** The number of the cell of each square of a map `w` x `h` squares (row by row; -1: in none), from the cells' edges. */
export function cellsOfSquares(cells: CellBox[], w: number, h: number): Int32Array {
  const out = new Int32Array(w * h).fill(-1);
  for (const c of cells) {
    for (let y = Math.max(Math.round(c.north), 0); y < Math.min(Math.round(c.south), h); y++) {
      for (let x = Math.max(Math.round(c.west), 0); x < Math.min(Math.round(c.east), w); x++) out[y * w + x] = c.cell;
    }
  }
  return out;
}

/** The herds of no group, folded into one for each animal of each cell of the takers: a sign stands for a cell's members of an animal, not for
 * a square's share of them (the cell's members are dealt over its squares one by one, herds.ts `slotTable`, so a cell of fewer members than
 * squares would otherwise show a sign of one in each of its first squares). The folded herd holds all their members, at the place and the
 * square of the largest share (the first of the equal ones, in the order of the squares), which is on dry ground. */
export class CellFold {
  private folded = new Map<string, { herd: Herd; most: number }>();

  /** Take in herd `d` of the cell `cell` (a herd of a group is not folded: the caller keeps it). */
  add(d: Herd, cell: number): void {
    const key = `${cell}:${d.animal}`, held = this.folded.get(key);
    if (!held) { this.folded.set(key, { herd: { ...d }, most: d.members }); return; }
    held.herd.members += d.members;
    if (d.members > held.most) { Object.assign(held.herd, { sx: d.sx, sy: d.sy, home: d.home, length: d.length, ways: d.ways }); held.most = d.members; }
  }

  /** The folded herds, in the order their cells and animals came in. */
  herds(): Herd[] { return [...this.folded.values()].map(h => h.herd); }
}

/** Whether the herds `a` and `b` are the same in everything a layout of signs and a tap on them read (the groups are the same objects): a layout
 * made of one stands for the other. */
export function sameHerds(a: Herd[], b: Herd[]): boolean {
  return a.length === b.length && a.every((d, i) => {
    const e = b[i];
    return d.sx === e.sx && d.sy === e.sy && d.members === e.members && d.animal === e.animal && d.length === e.length && d.radius === e.radius && d.group === e.group && d.home[0] === e.home[0] && d.home[1] === e.home[1];
  });
}

/** Where herd `d`'s middle stands at the page's real time `ms` (performance's ms), m from the map's corner (squares of `cellM` m): at its
 * home while its group has no plan for the bout yet (`WalkGroup.settle`: a frame plans as many as its budget allows). */
export function herdAt(d: Herd, ms: number, cellM: number): [number, number] {
  return d.group?.settle(ms / 1000) ? d.group.middleAt(ms / 1000) : [d.sx * cellM + d.home[0], d.sy * cellM + d.home[1]];
}

/** Where the bodies of herd `d` are at the page's real time `ms` (performance's ms), m from the map's corner, and whether that is final: the
 * middle of its group where it has one; else of the group of the walk (`squares` of it, those a coarse herd may stand in) drawn as its animal that
 * stands nearest the herd's mark (the groups of a square are made on unread ground for this, as the page asks of far marks; `made`: the
 * square's groups are made on its ground read, so they will not move), else the mark's own place. */
export function bodiesOf(table: Timetable, d: Herd, squares: [number, number][], ms: number, cellM: number): { at: [number, number]; made: boolean } {
  if (d.group) return { at: herdAt(d, ms, cellM), made: true };
  const mark: [number, number] = [d.sx * cellM + d.home[0], d.sy * cellM + d.home[1]];
  let best: WalkGroup | null = null, near = Infinity;
  for (const [sx, sy] of squares) {
    if (!(table.table.bySquare.get(sy * table.w + sx) ?? []).some(s => s.first === d.animal || s.second === d.animal)) continue;
    for (const g of table.groupsIn(sx, sy)) {
      const far = g.spec.animal === d.animal ? Math.hypot(g.home[0] - mark[0], g.home[1] - mark[1]) : Infinity;
      if (far < near) { best = g; near = far; }
    }
  }
  if (!best) return { at: mark, made: false };
  const s = ms / 1000;
  return { at: best.settle(s) ? best.middleAt(s) : best.home, made: table.madeDownTo(best.spec.sx, best.spec.sy) < Infinity };
}

/** The streams of a cell's slot the first place of its herd is drawn from (walk-seed.ts `unit`). */
const SHIFT_STREAMS = [41, 42];

/** The edges of a cell of the takers (squares from the map's corner) and its number. */
export type CellBox = Pick<TakerCell, 'cell' | 'west' | 'north' | 'east' | 'south'>;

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
      const members = Math.floor(s.adults + s.young), adultKg = s.adultKg, pick = members > 0 ? pickOfSlot(s) : null;
      if (!pick) continue;
      const { at, home } = cellPoint(c, s.slot, wet, w, cellM);
      const parts: [number, number][] = [[pick.first, pick.shapes[0]], [pick.second, pick.shapes[1]]];
      const first = pick.first === pick.second ? members : Math.floor(members * pick.share), counts = [first, members - first];
      parts.forEach(([animal, shape], i) => {
        if (counts[i] > 0) out.push({ sx: at[0], sy: at[1], members: counts[i], animal, length: lengthOf(adultKg) * shape, home, radius: 0, ways: { range: Math.min(s.roamM, cellM / 2) }, group: null });
      });
    }
  }
  return out;
}
