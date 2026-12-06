// The kills of a month as the page draws them (docs/tape.md "Takers", handover 10.4): the core says how many members of each prey
// slot of a cell each eater slot of the cell killed (`TakerKill`); the page draws a scene for each whole member of them, in the
// square where the member stood (lib/herd_marks.wgsl `kill_times`, walkers.wgsl): a hunter of the eater slot stands near the prey, walks to it,
// the prey runs a short way, and at the kill it is gone; the hunter stays there until the gap ends. Which members: the prey are the ranks that vanish from the prey slot
// in the gap, the first after those that walk away over an edge (`herds.ts` `slotTable`), so a prey member never leaves twice
// and never comes back; the hunters are the first members of the eater slot that stand in the square both before and after.
// The counts are whole (`wholeMembers`): a kill's members are its floor and one more with the probability of the fraction (a hash of the
// cell, the slots and the month), never rounded up (CLAUDE.md 3.2).

/** The members of prey group `preyGroup` of cell `cell` that eater group `eaterGroup` of the same cell killed in the last month
 * (tape/src/herds.rs): a group is a slot's adults (0 to the slots - 1) or its young (the slots on). */
export interface TakerKill { cell: number; preyGroup: number; eaterGroup: number; members: number }

/** The share of the members of a slot of `n` whole members that stand in square `j` of the `q` squares of its cell:
 * member r stands in square r mod q. */
export const split = (n: number, q: number, j: number) => (n > j ? Math.floor((n - 1 - j) / q) + 1 : 0);

/** A slot of a cell as the kills read it: its row in the table, its slot in the core, the members it held before the gap and
 * holds after (whole), and the members of those that vanish that walk away over an edge. */
export interface KillSlot { row: number; slot: number; was: number; is: number; out: number }

/** A kill as the draw holds it: the square of the cell it stands in (the `j` of `split`), the table rows of the prey's slot and of
 * the hunter's, the rank of each in that square, and whether the prey is young. */
export interface KillPair { square: number; preyRow: number; hunterRow: number; preyRank: number; hunterRank: number; young: boolean }

/** What the kills of a cell make of its table: for each row, the members that are killed in each square (of a prey slot), of those
 * the young (they are the first), or that hunt in each (of an eater slot), and the kills themselves. */
export interface Assigned { killed: Map<number, number[]>; killedYoung: Map<number, number[]>; hunting: Map<number, number[]>; pairs: KillPair[] }

/** A number 0..1 of the numbers `n` (a hash that mixes them all). */
export function unitOf(...n: number[]): number {
  let x = 0x9e3779b9;
  for (const v of n) {
    x = Math.imul(x ^ (v | 0), 0x85ebca6b);
    x ^= x >>> 13;
    x = Math.imul(x, 0xc2b2ae35);
    x ^= x >>> 16;
  }
  return (x >>> 0) / 4294967296;
}

/** The whole members of a record of `members` (a real count): its floor, and one more with the probability of its fraction (a hash
 * of `key`), never rounded up (CLAUDE.md 3.2). */
export function wholeMembers(members: number, ...key: number[]): number {
  const whole = Math.floor(members);
  return whole + (unitOf(...key) < members - whole ? 1 : 0);
}

/** The kills `records` of cell `cell` of `squares` squares, among its slots `slots` (of `groups` slots each of adults and young), for
 * the month `month`: at most `most` of them. A record of young prey is taken before one of adults, so the killed of a slot that are young
 * are its first.
 * A kill's members are the floor of the record's members and one more with the probability of its fraction. Each is a prey member
 * that vanishes in the gap by no walk (the first of them, in order, in its square) and a hunter of the eater slot that stands in
 * the same square before and after (the first, in order); where a square has no more of either, the next square is tried, and a
 * kill that finds none is not drawn (its prey vanishes as the others do). Records of slots that did not stand before and after
 * (`slots` holds those only) are not drawn. */
export function assignKills(cell: number, squares: number, records: TakerKill[], slots: KillSlot[], month: number, most: number, groups: number): Assigned {
  const out: Assigned = { killed: new Map(), killedYoung: new Map(), hunting: new Map(), pairs: [] };
  const row = (slot: number) => slots.find(s => s.slot === slot);
  const room = (k: KillSlot, j: number) => ({
    // The members that vanish in square j by no walk, and those that stand in it before and after.
    dying: split(k.was, squares, j) - split(k.is + k.out, squares, j),
    staying: Math.min(split(k.was, squares, j), split(k.is, squares, j)),
    first: split(k.is + k.out, squares, j),
  });
  const count = (map: Map<number, number[]>, r: number) => map.get(r) ?? map.set(r, new Array(squares).fill(0)).get(r)!;
  for (const rec of [...records].sort((a, b) => Number(b.preyGroup >= groups) - Number(a.preyGroup >= groups))) {
    const prey = row(rec.preyGroup % groups), eater = row(rec.eaterGroup % groups), young = rec.preyGroup >= groups;
    if (!prey || !eater) continue;
    let n = wholeMembers(rec.members, cell, rec.preyGroup, rec.eaterGroup, month, 1);
    let j = Math.floor(unitOf(cell, rec.preyGroup, rec.eaterGroup, month, 2) * squares);
    const killed = count(out.killed, prey.row), killedYoung = count(out.killedYoung, prey.row), hunting = count(out.hunting, eater.row);
    while (n > 0 && out.pairs.length < most) {
      let found = -1;
      for (let t = 0; t < squares && found < 0; t++) {
        const at = (j + t) % squares;
        if (killed[at] < room(prey, at).dying && hunting[at] < room(eater, at).staying) found = at;
      }
      if (found < 0) break;
      out.pairs.push({ square: found, preyRow: prey.row, hunterRow: eater.row, preyRank: room(prey, found).first + killed[found]++, hunterRank: hunting[found]++, young });
      if (young) killedYoung[found]++;
      j = found + 1;
      n--;
    }
  }
  return out;
}
