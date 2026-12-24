// The takers of a world's cells as the page holds them (wasm/src/frames.rs `takers`, view/src/herds.rs), and the slots of each square
// the walk is made from: between two frames each slot of takers of each square holds its members before and after, whole (who
// exists, which the walk's groups, walk-timetable.ts, are told); where a member walks is the walk's own, on the real clock.
import { Pick, drawnKind, lengthOf, pickOf } from './animal-form';
import type { SlotLife } from './walk/walk-types';
import { herdSize } from './walk/walk-kinds';
import { TakerKill, assignKills, split } from './kills';
import type { Moves, WayIndex } from './way-index';
import type { Steps } from './month-stage';
import type { Holes } from './walk/walk-holes';
import { HERD_CELL, HERD_CELL_WORDS, HERD_FLOW, HERD_FLOW_WORDS, HERD_KILL, HERD_KILL_WORDS, HERD_SLOT, HERD_SLOT_WORDS } from './layout';

/** The cell `cell` of the map, its edges in squares, and its slots of takers. */
export interface TakerCell { cell: number; west: number; north: number; east: number; south: number; slots: SlotLife[] }

/** A lot of members that landed in another cell in the last month: the cell and slot it left, the cell and slot it joined,
 * and its members (view/src/herds.rs). */
export interface TakerFlow { from: number; fromSlot: number; to: number; toSlot: number; members: number }
/** The takers of every cell that holds any, the lots that landed in the month before them, and the kills of that month. */
export interface Takers { cells: TakerCell[]; flows: TakerFlow[]; kills: TakerKill[] }

/** The list last read and what it held: a frame's list is read once, whoever asks for it (`readTakers`). */
let lastBytes: Uint8Array | null = null, lastTakers: Takers | null = null;

/** Read the takers' list `bytes` (view/src/herds.rs; the words' places are the generated layout's): once for each list, the same takers to
 * every reader of it. */
export function readTakers(bytes: Uint8Array): Takers {
  if (bytes !== lastBytes || !lastTakers) { lastTakers = readList(bytes); lastBytes = bytes; }
  return lastTakers;
}

function readList(bytes: Uint8Array): Takers {
  if (bytes.length < 4) return { cells: [], flows: [], kills: [] };
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u = (i: number) => v.getUint32(4 * i, true), f = (i: number) => v.getFloat32(4 * i, true);
  const [C, S, F, K] = [HERD_CELL, HERD_SLOT, HERD_FLOW, HERD_KILL];
  const cells: TakerCell[] = [];
  let at = 1;
  for (let c = u(0); c > 0; c--) {
    const slots: SlotLife[] = [];
    const cell = { cell: u(at + C.cell), west: f(at + C.west), north: f(at + C.north), east: f(at + C.east), south: f(at + C.south), slots };
    const n = u(at + C.slots);
    at += HERD_CELL_WORDS;
    for (let s = 0; s < n; s++, at += HERD_SLOT_WORDS) {
      slots.push({
        cell: cell.cell, slot: u(at + S.slot), root: u(at + S.root), adults: f(at + S.adults), young: f(at + S.young), adultKg: f(at + S.adultKg), youngKg: f(at + S.youngKg),
        genes: { reach: f(at + S.reach), keep: f(at + S.keep), coat: f(at + S.coat), enzyme: f(at + S.enzyme), strength: f(at + S.strength) },
        roamM: f(at + S.roamM), walkMs: f(at + S.walkMs), forageMs: f(at + S.forageMs), standM: f(at + S.standM), perMJ: f(at + S.perMJ),
        work: f(at + S.work), drinksPerDay: f(at + S.drinksPerDay), restW: f(at + S.restW), sprintMs: f(at + S.sprintMs), warmMs: f(at + S.warmMs),
      });
    }
    cells.push(cell);
  }
  const flows: TakerFlow[] = [];
  for (let n = at < bytes.length / 4 ? u(at++) : 0; n > 0; n--, at += HERD_FLOW_WORDS) {
    flows.push({ from: u(at + F.from), fromSlot: u(at + F.fromSlot), to: u(at + F.to), toSlot: u(at + F.toSlot), members: f(at + F.members) });
  }
  const kills: TakerKill[] = [];
  for (let n = at < bytes.length / 4 ? u(at++) : 0; n > 0; n--, at += HERD_KILL_WORDS) {
    kills.push({ cell: u(at + K.cell), preyGroup: u(at + K.preyGroup), eaterGroup: u(at + K.eaterGroup), members: f(at + K.members) });
  }
  return { cells, flows, kills };
}

/** The animals the kind of slot `s` is drawn as (`pickOf`, by its kind's adult mass and genes, and the herd it keeps: `herdSize`): the one place
 * that tells the animal, for the signs, the walk, the riders and the Animals panel, the same for every member of the kind, young or old. */
export const pickOfSlot = (s: { adultKg: number; genes: SlotLife['genes'] }): Pick | null => pickOf({ kg: s.adultKg, ...s.genes }, herdSize({ adultKg: s.adultKg, ...s.genes }));

/** What a slot's members are on the map: the animals of `pickOfSlot`, none where the eye cannot see its adults (`drawnKind`). Everything the
 * map shows of a kind's animals (their bodies and so their groups, plans, keys and hunts, their signs, their treks) asks this. */
export const bodiesPickOf = (s: { adultKg: number; genes: SlotLife['genes'] }): Pick | null => (drawnKind(s.adultKg) ? pickOfSlot(s) : null);

/** What a slot's members are drawn as and how long they are: of the frame that holds some. */
function lookOf(a: SlotLife | undefined, b: SlotLife | undefined): { pick: Pick | null; adultKg: number; adult: number; young: number } {
  const s = b && b.adults + b.young > 0 ? b : a ?? b!;
  const young = s.youngKg > 0 ? s.youngKg : s.adultKg * YOUNG_MASS_SHARE;
  return { pick: bodiesPickOf(s), adultKg: s.adultKg, adult: lengthOf(s.adultKg), young: lengthOf(young) };
}
/** The share of an adult's mass a young member weighs, where one of the two groups holds none to say. */
const YOUNG_MASS_SHARE = 0.1;

/** A slot of takers of one square as the walk reads it: its square and its row in the table (the slot, or another where two
 * kinds of a cell took the same), the cell, its slot in the core and its starting kind (the names `Slain` and `Victim` give it), the squares its cell has and this one's place among them,
 * its top ranks before the gap and after it (its counts and the members tools named dead, walk-holes.ts), its members before the gap and after (whole), the share of them young then, the mass of an
 * adult, kg, its length and a young member's, m (each with its animal's proportion), the height it stands, m (the core's), the animals its members are drawn as and the
 * share drawn as the first, the radius of its home range, m (`roamM`, no more than half the square), its walking speed, m/s, and
 * its kind's body temperature, K; its `REACH` and `STRENGTH` genes, the share of the day it is out eating, its trips to open liquid a day,
 * its walking speed at the full pace of its work and its gallop, m/s; the heaviest prey, kg, that it can take in its square (`preyKg`); the members of its square that went to another cell in the gap and those that came from another (`moves`), and those
 * of the ways of the last years (`ways`, members a year; way-index.ts). */
export interface SquareSlot {
  sx: number; sy: number; row: number; cell: number; slot: number; root: number; squares: number; at: number; top: { was: number; is: number }; was: number; is: number; youngWas: number; youngIs: number; adultKg: number; adultM: number; youngM: number; standM: number;
  first: number; second: number; share: number; shapes: [number, number]; range: number; walkMs: number; forageMs: number; perMJ: number; restW: number; keep: number;
  reach: number; strength: number; preyKg: number; work: number; drinks: number; warmMs: number; sprintMs: number; moves: Moves; ways: Moves;
}

/** A kill as the walk draws it: the square it is in, the table rows of its prey and its hunter, their ranks in the square. */
interface KillScene { sx: number; sy: number; preyRow: number; hunterRow: number; preyRank: number; hunterRank: number }

/** What `slotTable` makes: the slots of every square that holds takers, by square (`sy` * map width + `sx`); the kills of the
 * month; and the row each slot of each cell takes, by the cell, the slot and the starting kind (`rowKey`). */
export interface SlotTable { slots: SquareSlot[]; bySquare: Map<number, SquareSlot[]>; kills: KillScene[]; rows: Map<string, number> }

/** The key of a slot's row in `SlotTable.rows`: the cell, the slot, and the starting kind the slot descends from. */
export const rowKey = (cell: number, slot: number, root: number) => `${cell}:${slot}:${root}`;

/** The slots of the squares of a map `w` x `h` squares of `cellM` m that holds `slots` slots a square, from the takers before the
 * gap (`before`: none where the world is shown at once) and after it (`after`), the kills of the month `month` and the ways of the last years `ways`. A slot that
 * changed its kind in the gap takes a row of its own. A cell's members are split over its squares one by one: the first that came
 * are the first born, the first that went the first to die, then those that are killed. Made in steps, a cell each (a step yields its squares). */
export function* slotTable(before: TakerCell[] | null, after: Takers, w: number, slots: number, month: number, cellM: number, ways: WayIndex, holes: Holes, frame: number): Steps<SlotTable> {
  const inBefore = new Map((before ?? []).map(c => [c.cell, c]));
  const inAfter = new Map(after.cells.map(c => [c.cell, c]));
  const killsOf = new Map<number, TakerKill[]>();
  for (const k of before ? after.kills : []) killsOf.set(k.cell, [...(killsOf.get(k.cell) ?? []), k]);
  const out: SlotTable = { slots: [], bySquare: new Map(), kills: [], rows: new Map() };
  for (const i of new Set([...inBefore.keys(), ...inAfter.keys()])) {
    const a = inBefore.get(i), b = inAfter.get(i), cell = (b ?? a)!;
    // The slots of both frames, one entry each by slot and kind; each in a row of its own.
    const entries = new Map<string, [SlotLife | undefined, SlotLife | undefined]>();
    for (const s of a?.slots ?? []) entries.set(`${s.slot}:${s.root}`, [s, undefined]);
    for (const s of b?.slots ?? []) entries.set(`${s.slot}:${s.root}`, [entries.get(`${s.slot}:${s.root}`)?.[0], s]);
    const used = new Set<number>();
    const placed = [...entries.values()].map(([p, q]) => {
      const want = (q ?? p)!.slot;
      const row = !used.has(want) ? want : [...Array(slots).keys()].find(r => !used.has(r)) ?? -1;
      used.add(row);
      return { row, p, q, look: lookOf(p, q) };
    });
    const [west, north] = [Math.round(cell.west), Math.round(cell.north)], across = Math.round(cell.east) - west, squares = across * (Math.round(cell.south) - north);
    // A slot's top ranks: its counts with the members tools named dead counted in; the kills vanish from above them, so they pick no hole.
    const topsOf = (p: SlotLife | undefined, q: SlotLife | undefined) => { const k = (q ?? p)!; return { was: holes.topOf(i, k.slot, k.root, members(p), frame - 1), is: holes.topOf(i, k.slot, k.root, members(q), frame) }; };
    // (A kill whose prey or hunter has no bodies is not played: the cell's few are those one can see.)
    const hunts = placed.flatMap(({ row, p, q, look }) => (p && q && row >= 0 && look.pick ? [{ row, slot: q.slot, ...topsOf(p, q), out: 0 }] : []));
    const pairs = assignKills(i, squares, killsOf.get(i) ?? [], hunts, month, KILLS_PER_CELL, slots);
    for (const pair of pairs) out.kills.push({ sx: west + (pair.square % across), sy: north + Math.floor(pair.square / across), preyRow: pair.preyRow, hunterRow: pair.hunterRow, preyRank: pair.preyRank, hunterRank: pair.hunterRank });
    // (The prey a hunter's pack is sized by is all the cell's, seen or not.)
    const prey = placed.flatMap(({ row, p, q, look }) => (row >= 0 && (q ?? p)!.genes.strength <= 0 ? [{ kg: look.adultKg, members: members(q) }] : []));
    for (const { row, p, q, look } of placed) {
      if (row < 0) continue;
      out.rows.set(rowKey(i, (q ?? p)!.slot, (q ?? p)!.root), row);
      const pick = look.pick;
      if (!pick) continue;
      const gone = movedOf(before ? after.flows : [], inAfter, cell, (q ?? p)!.slot, true), came = movedOf(before ? after.flows : [], inAfter, cell, (q ?? p)!.slot, false);
      const root = (q ?? p)!.root, kin = placed.filter(o => (o.q ?? o.p)!.root === root), kinAll = kin.reduce((n, o) => n + members(o.q ?? o.p), 0);
      const wayMoves = ways.moves(i, root, [(cell.west + cell.east) / 2, (cell.north + cell.south) / 2]), kinShare = kinAll > 0 ? (members(q ?? p) / kinAll) : 1 / kin.length;
      const young = (s: SlotLife | undefined) => (s && s.adults + s.young > 0 ? s.young / (s.adults + s.young) : NaN);
      const yBefore = young(p), yAfter = young(q), s = (q ?? p)!, wasAll = members(p), isAll = members(q), top = topsOf(p, q);
      holes.prune(i, s.slot, s.root, isAll, frame);
      for (let j = 0; j < squares; j++) {
        const sx = west + (j % across), sy = north + Math.floor(j / across), was = split(wasAll, squares, j), is = split(isAll, squares, j);
        const here = { was: split(top.was, squares, j), is: split(top.is, squares, j) };
        if (Math.max(was, is, here.was, here.is) < 1) continue;
        const slot: SquareSlot = {
          sx, sy, row, cell: i, slot: (q ?? p)!.slot, root: (q ?? p)!.root, squares, at: j, top: here, was, is, youngWas: Number.isNaN(yBefore) ? yAfter : yBefore, youngIs: Number.isNaN(yAfter) ? yBefore : yAfter, adultKg: look.adultKg, adultM: look.adult, youngM: look.young, standM: s.standM,
          first: pick.first, second: pick.second, share: pick.share, shapes: pick.shapes, range: Math.min(s.roamM, cellM / 2), walkMs: s.walkMs, forageMs: s.forageMs, perMJ: s.perMJ, restW: s.restW, keep: s.genes.keep,
          reach: s.genes.reach, strength: s.genes.strength, preyKg: preyKg(prey, s.genes.strength * look.adultKg, squares, j), work: s.work, drinks: s.drinksPerDay, warmMs: s.warmMs, sprintMs: s.sprintMs,
          moves: { out: split(Math.round(gone.members), squares, j), outWay: gone.way, into: split(Math.round(came.members), squares, j), intoWay: came.way },
          ways: { out: split(Math.round(wayMoves.out * kinShare), squares, j), outWay: wayMoves.outWay, into: split(Math.round(wayMoves.into * kinShare), squares, j), intoWay: wayMoves.intoWay },
        };
        out.slots.push(slot);
        const at = sy * w + sx;
        out.bySquare.set(at, [...(out.bySquare.get(at) ?? []), slot]);
      }
    }
    yield squares;
  }
  holes.sweep(new Set(after.cells.flatMap(c => c.slots.map(x => rowKey(c.cell, x.slot, x.root)))), frame);
  return out;
}

/** The heaviest prey, kg, of the `prey` of a cell of `squares` squares that stands in its square `j` and weighs no more than `mostKg`
 * (a hunter's strength times its mass; none: 0). */
function preyKg(prey: { kg: number; members: number }[], mostKg: number, squares: number, j: number): number {
  return prey.reduce((most, o) => (o.kg <= mostKg && split(o.members, squares, j) > 0 ? Math.max(most, o.kg) : most), 0);
}

/** The members of slot `slot` of cell `cell` that went to other cells (`leaving`) or came from them in the gap, and the way of the
 * cell most of them went to or came from, from the cell's middle to the other's: a unit vector (none: 0, 0). */
function movedOf(flows: TakerFlow[], cells: Map<number, TakerCell>, cell: TakerCell, slot: number, leaving: boolean): { members: number; way: [number, number] } {
  const lots = flows.filter(f => leaving ? f.from === cell.cell && f.fromSlot === slot : f.to === cell.cell && f.toSlot === slot);
  const other = (f: TakerFlow) => cells.get(leaving ? f.to : f.from), best = new Map<number, number>();
  for (const f of lots) best.set(leaving ? f.to : f.from, (best.get(leaving ? f.to : f.from) ?? 0) + f.members);
  const [id] = [...best.entries()].sort((a, b) => b[1] - a[1])[0] ?? [];
  const far = lots.length && id !== undefined ? other(lots.find(f => (leaving ? f.to : f.from) === id)!) : undefined;
  const middle = (c: TakerCell): [number, number] => [(c.west + c.east) / 2, (c.north + c.south) / 2];
  const dx = far ? middle(far)[0] - middle(cell)[0] : 0, dy = far ? middle(far)[1] - middle(cell)[1] : 0, d = Math.hypot(dx, dy);
  return { members: lots.reduce((a, f) => a + f.members, 0), way: d > 0 ? [dx / d, dy / d] : [0, 0] };
}

/** The members of a slot in a frame, whole. */
const members = (s: SlotLife | undefined) => Math.floor((s?.adults ?? 0) + (s?.young ?? 0));

/** The kills of one cell the walk takes up in a month, at most (walk-chases.ts plays a few at a time). */
const KILLS_PER_CELL = 8;
