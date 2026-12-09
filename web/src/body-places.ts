// Where the members of the takers that an edit killed stood (web/src/bodies.ts): the places of the groups' members are the walk's
// (walk-group.ts `keyOf`: a function of seeds and the page's real time, or the scene's that holds it, walk-chases.ts), so the page asks the group of the slot the member left
// at the moment the frame the edit brought arrived, never a second copy of it.
import type { Creatures } from './creatures';
import type { SlotTable, TakerCell } from './herds';

/** The members one record asks the places of at most. */
export const PLACES_MOST = 64;

/** A member that vanished from a slot at a frame: the square it stood in, its slot's row in the table, its rank in the square, and
 * whether it is young. */
export interface Vanished { sx: number; sy: number; row: number; rank: number; young: boolean }
/** Where it stood: m from the map's north-west corner, the animal it is (the library's index) and its length, m. */
export interface Place { x: number; y: number; ent: number; len: number }

/** The members of slot row `row` of cell `cell` that vanished between the two frames of `table` (a map `w` squares across): the
 * ranks past those that stay or are killed by a hunter, in each square the cell holds, square after square. */
export function vanishedOf(table: SlotTable, w: number, cell: TakerCell, row: number, young: boolean): Vanished[] {
  const [west, north] = [Math.round(cell.west), Math.round(cell.north)], across = Math.round(cell.east) - west, squares = across * (Math.round(cell.south) - north);
  const out: Vanished[] = [];
  for (let j = 0; j < squares; j++) {
    const sx = west + (j % across), sy = north + Math.floor(j / across), slot = table.bySquare.get(sy * w + sx)?.find(s => s.row === row);
    if (!slot) continue;
    const killed = table.kills.filter(k => k.sx === sx && k.sy === sy && k.preyRow === row).length;
    for (let rank = slot.is + killed; rank < slot.was; rank++) out.push({ sx, sy, row, rank, young });
  }
  return out;
}

/** Where the members `asked` stood at the real time `t`, s (the frame the edit brought arrived): their places, in the order asked
 * (null: the member's group has no dry home, or its animal is not baked). */
export function vanishedPlaces(creatures: Creatures, t: number, asked: Vanished[]): (Place | null)[] {
  const table = creatures.walk(t);
  return asked.map(a => {
    const g = table?.groupsIn(a.sx, a.sy).find(g => g.slot === a.row && a.rank >= g.ranks[0] && a.rank < g.ranks[1]);
    if (!g) return null;
    const key = creatures.chases.keyOf(g, a.rank, t) ?? g.keyOf(a.rank, t), s = Math.min(Math.max(t, key.t0), key.t1) - key.t0;
    return { x: key.p0[0] + key.v[0] * s, y: key.p0[1] + key.v[1] * s, ent: key.animal, len: a.young ? g.spec.youngM : g.spec.adultM };
  });
}
