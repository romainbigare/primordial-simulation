// The takers of a world's cells as the page holds them (wasm/src/lib.rs `takers`, tape/src/herds.rs), and the slots of each square
// the walk is made from: between two frames each slot of takers of each square holds its members before and after, whole (who
// exists, which the walk's groups, walk-timetable.ts, are told); where a member walks is the walk's own, on the real clock.
import { Genes, Pick, lengthOf, pickOf } from './animal-form';
import { TakerKill, assignKills, split } from './kills';

/** The record sizes of the takers' list, as the core says (`meta`'s `herds`): words a cell, words a slot, words a landed lot,
 * words a kill, slots a cell. */
export interface Words { cell_words: number; slot_words: number; flow_words: number; kill_words: number; slots: number }
/** A slot of takers of a cell: its slot, the starting kind it descends from, its adults and young (members), their
 * living mass each, kg, its kind's genes the animal is told by (animal-form.ts: all but the mass), the spread of its
 * members' wandering (`ROAM`, log10 m: the radius of its home range) and the walking speed of an adult, m/s. */
export interface TakerSlot { slot: number; root: number; adults: number; young: number; adultKg: number; youngKg: number; genes: Omit<Genes, 'kg'>; roam: number; walk: number }
/** The cell `cell` of the map, its edges in squares, and its slots of takers. */
export interface TakerCell { cell: number; west: number; north: number; east: number; south: number; slots: TakerSlot[] }

/** A lot of members that landed in another cell in the last month: the cell and slot it left, the cell and slot it joined,
 * and its members (tape/src/herds.rs). */
export interface TakerFlow { from: number; fromSlot: number; to: number; toSlot: number; members: number }
/** The takers of every cell that holds any, the lots that landed in the month before them, and the kills of that month. */
export interface Takers { cells: TakerCell[]; flows: TakerFlow[]; kills: TakerKill[] }

/** Read the takers' list `bytes` (tape/src/herds.rs). */
export function readTakers(bytes: Uint8Array, words: Words): Takers {
  if (bytes.length < 4) return { cells: [], flows: [], kills: [] };
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u = (i: number) => v.getUint32(4 * i, true), f = (i: number) => v.getFloat32(4 * i, true);
  const cells: TakerCell[] = [];
  let at = 1;
  for (let c = u(0); c > 0; c--) {
    const slots: TakerSlot[] = [];
    const cell = { cell: u(at), west: f(at + 1), north: f(at + 2), east: f(at + 3), south: f(at + 4), slots };
    const n = u(at + 5);
    at += words.cell_words;
    for (let s = 0; s < n; s++, at += words.slot_words) {
      slots.push({ slot: u(at), root: u(at + 1), adults: f(at + 2), young: f(at + 3), adultKg: f(at + 4), youngKg: f(at + 5), genes: { reach: f(at + 6), keep: f(at + 7), coat: f(at + 8), enzyme: f(at + 9), strength: f(at + 10) }, roam: f(at + 11), walk: f(at + 12) });
    }
    cells.push(cell);
  }
  const flows: TakerFlow[] = [];
  for (let n = at < bytes.length / 4 ? u(at++) : 0; n > 0; n--, at += words.flow_words) {
    flows.push({ from: u(at), fromSlot: u(at + 1), to: u(at + 2), toSlot: u(at + 3), members: f(at + 4) });
  }
  const kills: TakerKill[] = [];
  for (let n = at < bytes.length / 4 ? u(at++) : 0; n > 0; n--, at += words.kill_words) {
    kills.push({ cell: u(at), preyGroup: u(at + 1), eaterGroup: u(at + 2), members: f(at + 3) });
  }
  return { cells, flows, kills };
}

/** The sites on a square's side that the draw's corner is counted in (lib/herd_marks.wgsl: the corner is a site cell and the metres
 * into it, in double precision, so the GPU's single precision only counts metres inside one; a power of two). */
export const SITES_SIDE = 64;

/** What a slot's members are drawn as and how long they are: of the frame that holds some. */
function lookOf(a: TakerSlot | undefined, b: TakerSlot | undefined): { pick: Pick | null; adultKg: number; adult: number; young: number } {
  const s = b && b.adults + b.young > 0 ? b : a ?? b!;
  const adult = s.adultKg > 0 ? s.adultKg : s.youngKg / YOUNG_MASS_SHARE;
  const young = s.youngKg > 0 ? s.youngKg : s.adultKg * YOUNG_MASS_SHARE;
  return { pick: pickOf({ kg: adult, ...s.genes }), adultKg: adult, adult: lengthOf(adult), young: lengthOf(young) };
}
/** The share of an adult's mass a young member weighs, where one of the two groups holds none to say. */
const YOUNG_MASS_SHARE = 0.1;

/** A slot of takers of one square as the walk reads it: its square and its row in the table (the slot, or another where two
 * kinds of a cell took the same), its members before the gap and after (whole), the share of them young then, the mass of an
 * adult, kg, its length and a young member's, m (each with its animal's proportion), the animals its members are drawn as and the
 * share drawn as the first, the radius of its home range, m (10^`ROAM`, no more than half the square), its walking speed, m/s, and
 * its kind's body temperature, K. */
export interface SquareSlot {
  sx: number; sy: number; row: number; was: number; is: number; youngWas: number; youngIs: number; adultKg: number; adultM: number; youngM: number;
  first: number; second: number; share: number; shapes: [number, number]; range: number; walkMs: number; keep: number;
}

/** A kill as the walk draws it: the square it is in, the table rows of its prey and its hunter, their ranks in the square. */
export interface KillScene { sx: number; sy: number; preyRow: number; hunterRow: number; preyRank: number; hunterRank: number }

/** What `slotTable` makes: the slots of every square that holds takers, by square (`sy` * map width + `sx`); the kills of the
 * month; and the row each slot of each cell takes, by the cell, the slot and the starting kind (`rowKey`). */
export interface SlotTable { slots: SquareSlot[]; bySquare: Map<number, SquareSlot[]>; kills: KillScene[]; rows: Map<string, number> }

/** The key of a slot's row in `SlotTable.rows`: the cell, the slot, and the starting kind the slot descends from. */
export const rowKey = (cell: number, slot: number, root: number) => `${cell}:${slot}:${root}`;

/** The slots of the squares of a map `w` x `h` squares of `cellM` m that holds `slots` slots a square, from the takers before the
 * gap (`before`: none where the world is shown at once) and after it (`after`), and the kills of the month `month`. A slot that
 * changed its kind in the gap takes a row of its own. A cell's members are split over its squares one by one: the first that came
 * are the first born, the first that went the first to die, then those that are killed. */
export function slotTable(before: TakerCell[] | null, after: Takers, w: number, slots: number, month: number, cellM: number): SlotTable {
  const inBefore = new Map((before ?? []).map(c => [c.cell, c]));
  const inAfter = new Map(after.cells.map(c => [c.cell, c]));
  const killsOf = new Map<number, TakerKill[]>();
  for (const k of before ? after.kills : []) killsOf.set(k.cell, [...(killsOf.get(k.cell) ?? []), k]);
  const out: SlotTable = { slots: [], bySquare: new Map(), kills: [], rows: new Map() };
  for (const i of new Set([...inBefore.keys(), ...inAfter.keys()])) {
    const a = inBefore.get(i), b = inAfter.get(i), cell = (b ?? a)!;
    // The slots of both frames, one entry each by slot and kind; each in a row of its own.
    const entries = new Map<string, [TakerSlot | undefined, TakerSlot | undefined]>();
    for (const s of a?.slots ?? []) entries.set(`${s.slot}:${s.root}`, [s, undefined]);
    for (const s of b?.slots ?? []) entries.set(`${s.slot}:${s.root}`, [entries.get(`${s.slot}:${s.root}`)?.[0], s]);
    const used = new Set<number>();
    const placed = [...entries.values()].map(([p, q]) => {
      const want = (q ?? p)!.slot;
      const row = !used.has(want) ? want : [...Array(slots).keys()].find(r => !used.has(r)) ?? -1;
      used.add(row);
      return { row, p, q };
    });
    const [west, north] = [Math.round(cell.west), Math.round(cell.north)], across = Math.round(cell.east) - west, squares = across * (Math.round(cell.south) - north);
    const killed = assignKills(i, squares, killsOf.get(i) ?? [], placed.flatMap(({ row, p, q }) => (p && q && row >= 0 ? [{ row, slot: q.slot, was: members(p), is: members(q), out: 0 }] : [])), month, KILLS_PER_CELL, slots);
    for (const pair of killed.pairs) out.kills.push({ sx: west + (pair.square % across), sy: north + Math.floor(pair.square / across), preyRow: pair.preyRow, hunterRow: pair.hunterRow, preyRank: pair.preyRank, hunterRank: pair.hunterRank });
    for (const { row, p, q } of placed) {
      if (row < 0) continue;
      out.rows.set(rowKey(i, (q ?? p)!.slot, (q ?? p)!.root), row);
      const look = lookOf(p, q), pick = look.pick;
      if (!pick) continue;
      const young = (s: TakerSlot | undefined) => (s && s.adults + s.young > 0 ? s.young / (s.adults + s.young) : NaN);
      const yBefore = young(p), yAfter = young(q), s = (q ?? p)!, wasAll = members(p), isAll = members(q);
      for (let j = 0; j < squares; j++) {
        const sx = west + (j % across), sy = north + Math.floor(j / across), was = split(wasAll, squares, j), is = split(isAll, squares, j);
        if (Math.max(was, is) < 1) continue;
        const slot: SquareSlot = {
          sx, sy, row, was, is, youngWas: Number.isNaN(yBefore) ? yAfter : yBefore, youngIs: Number.isNaN(yAfter) ? yBefore : yAfter, adultKg: look.adultKg, adultM: look.adult, youngM: look.young,
          first: pick.first, second: pick.second, share: pick.share, shapes: pick.shapes, range: Math.min(10 ** s.roam, cellM / 2), walkMs: s.walk, keep: s.genes.keep,
        };
        out.slots.push(slot);
        const at = sy * w + sx;
        out.bySquare.set(at, [...(out.bySquare.get(at) ?? []), slot]);
      }
    }
  }
  return out;
}

/** The members of a slot in a frame, whole. */
const members = (s: TakerSlot | undefined) => Math.floor((s?.adults ?? 0) + (s?.young ?? 0));

/** The slots a square holds, as the core says (`meta`'s `herds.slots`). */
export const SLOTS = 8;

/** The kills the draw lists at most (lib/herd_walks.wgsl `KILLS_MOST`): each a scene of two animals, a hunter and its prey. */
export const KILLS_MOST = 256;
/** The squares in view the kills' list is shared by, and the kills one cell shows in a month, at most. */
const KILL_SQUARES = 25;
const KILLS_PER_CELL = Math.floor(KILLS_MOST / KILL_SQUARES);
