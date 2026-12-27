// The kills of a month as the walk plays them (docs/tape.md "Takers", handover 10.4): the core says how many members of each prey
// slot of a cell each eater slot of the cell killed (`TakerKill`); the walk plays a chase for some of the whole members of them (walk-chases.ts),
// in a square where both kinds stood. Which member did it is picked here, from the counts alone: the hunters are the members of the
// eater slot that stand in the square both before and after, each at most once a month. Which member was caught is the walk's to say
// (the one nearest its hunter): the count after the month is the core's, so a member caught that the count still holds is born again.
// The counts are whole (`wholeMembers`): a kill's members are its floor and one more with the probability of the fraction (a hash of the
// cell's place, the slots and the month), never rounded up (CLAUDE.md 3.2).
import { seedOf, unit } from './seed';

/** The members of prey group `preyGroup` of cell `cell` that eater group `eaterGroup` of the same cell killed in the last month
 * (view/src/herds.rs): a group is a slot's adults (0 to the slots - 1) or its young (the slots on). */
export interface TakerKill { cell: number; preyGroup: number; eaterGroup: number; members: number }

/** The share of the members of a slot of `n` whole members that stand in square `j` of the `q` squares of its cell:
 * member r stands in square r mod q. */
export const split = (n: number, q: number, j: number) => (n > j ? Math.floor((n - 1 - j) / q) + 1 : 0);

/** A slot of a cell as the kills read it: its row in the table, its slot in the core, and the members it held before the month
 * and holds after (whole). */
export interface KillSlot { row: number; slot: number; was: number; is: number }

/** A kill as the draw holds it: the square of the cell it stands in (the `j` of `split`), the table rows of the prey's slot and of
 * the hunter's, and the hunter's rank in that square. */
export interface KillPair { square: number; preyRow: number; hunterRow: number; hunterRank: number }

/** The whole members of a record of `members` (a real count): its floor, and one more with the probability of its fraction (a hash
 * of `key`), never rounded up (CLAUDE.md 3.2). */
export function wholeMembers(members: number, ...key: number[]): number {
  const whole = Math.floor(members);
  return whole + (unit(seedOf(...key), 0) < members - whole ? 1 : 0);
}

/** The kills `records` of a cell of `squares` squares, drawn by its place `cell` (its first square's number), among its slots `slots` (of `groups` slots each of adults and young), for
 * the month `month`: at most `most` of them.
 * A kill's members are the floor of the record's members and one more with the probability of its fraction. Each takes a square where
 * the prey's slot stood before the month and a hunter of the eater slot stands before and after that has no kill of it yet (the
 * hunters of a square in an order that starts at a drawn one); where a square has none, the next is tried, and a kill that finds
 * none is not drawn. Records of slots that are not in `slots` are not drawn. */
export function assignKills(cell: number, squares: number, records: TakerKill[], slots: KillSlot[], month: number, most: number, groups: number): KillPair[] {
  const pairs: KillPair[] = [], hunting = new Map<number, number[]>();
  const row = (slot: number) => slots.find(s => s.slot === slot);
  for (const rec of records) {
    const prey = row(rec.preyGroup % groups), eater = row(rec.eaterGroup % groups);
    if (!prey || !eater) continue;
    let n = wholeMembers(rec.members, cell, rec.preyGroup, rec.eaterGroup, month, 1);
    let j = Math.floor(unit(seedOf(cell, rec.preyGroup, rec.eaterGroup, month), 2) * squares);
    const hunters = hunting.get(eater.row) ?? hunting.set(eater.row, new Array(squares).fill(0)).get(eater.row)!;
    const stay = (at: number) => Math.min(split(eater.was, squares, at), split(eater.is, squares, at));
    while (n > 0 && pairs.length < most) {
      let found = -1;
      for (let t = 0; t < squares && found < 0; t++) {
        const at = (j + t) % squares;
        if (split(prey.was, squares, at) > 0 && hunters[at] < stay(at)) found = at;
      }
      if (found < 0) break;
      const first = Math.floor(unit(seedOf(cell, eater.slot, month, found), 3) * stay(found));
      pairs.push({ square: found, preyRow: prey.row, hunterRow: eater.row, hunterRank: (first + hunters[found]++) % stay(found) });
      j = found + 1;
      n--;
    }
  }
  return pairs;
}
