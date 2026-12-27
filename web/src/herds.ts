// The takers of a world's cells as the page holds them (wasm/src/frames.rs `takers`, view/src/herds.rs): one record for each cell
// that holds any, and the lots and kills of the month. A list is read once, and a cell whose bytes are those of the list before is
// the same record, so what is made from it (herd-cells.ts) is made again only for the cells that changed.
import { Pick, drawnKind, pickOf } from './animal-form';
import type { SlotLife } from './walk/walk-types';
import { herdSize } from './walk/walk-kinds';
import { TakerKill, split } from './kills';
import { HERD_CELL, HERD_CELL_WORDS, HERD_FLOW, HERD_FLOW_WORDS, HERD_KILL, HERD_KILL_WORDS, HERD_SLOT, HERD_SLOTS, HERD_SLOT_WORDS } from './layout';

/** The record of cell `cell` of the map: its edges in squares, its slots of takers and its own copy of its words in the list. */
export interface TakerCell { cell: number; west: number; north: number; east: number; south: number; slots: SlotLife[]; words?: Uint32Array }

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
  if (bytes !== lastBytes || !lastTakers) { lastTakers = readList(bytes, lastTakers?.cells ?? []); lastBytes = bytes; }
  return lastTakers;
}

function readList(bytes: Uint8Array, before: TakerCell[]): Takers {
  if (bytes.length < 4) return { cells: [], flows: [], kills: [] };
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u = (i: number) => v.getUint32(4 * i, true), f = (i: number) => v.getFloat32(4 * i, true);
  const [C, S, F, K] = [HERD_CELL, HERD_SLOT, HERD_FLOW, HERD_KILL];
  const words = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 2), cells: TakerCell[] = [];
  let at = 1, old = 0;
  for (let c = u(0); c > 0; c--) {
    const n = u(at + C.slots), record = words.subarray(at, at + HERD_CELL_WORDS + n * HERD_SLOT_WORDS), id = u(at + C.cell);
    // (Both lists are in the cells' order.)
    while (old < before.length && before[old].cell < id) old++;
    const was = before[old];
    if (was && was.cell === id && sameWords(was.words, record)) { cells.push(was); at += record.length; continue; }
    const slots: SlotLife[] = [];
    const cell = { cell: id, west: f(at + C.west), north: f(at + C.north), east: f(at + C.east), south: f(at + C.south), slots, words: record.slice() };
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

/** The cells changed (cut as the ground rose, or put back by an undo), on a map `w` squares wide: `was` and `now` are the cell of
 * each square before and after. What is kept by a cell's number goes over through this one map of squares. A cell whose squares
 * stay keeps its record, lots and kills under its new number. Any other new cell holds in each of its squares what that square
 * held (`split` of its old cell's members); the lots and kills of the old cells are let go. */
export interface Recut {
  /** The list `t` in the cells now, the same list each time it is asked. */
  list(t: Takers): Takers;
  /** The member of rank `rank` of the old cell `cell` (its square's `split`) in the cells now. */
  rank(cell: number, rank: number): [number, number];
}

/** The map from the cells `was` to the cells `now`. The list last read goes over too, so the next read finds its unchanged records. */
export function recut(was: Uint32Array, now: Uint32Array, w: number): Recut {
  const before = squaresOfCells(was), after = [...squaresOfCells(now)].sort((a, b) => a[0] - b[0]);
  /** The new number of each old cell whose squares stay. */
  const stays = new Map<number, number>();
  for (const [id, squares] of after) if (before.get(was[squares[0]])!.length === squares.length && squares.every(s => was[s] === was[squares[0]])) stays.set(was[squares[0]], id);
  const records = new Map<TakerCell, TakerCell>(), lists = new Map<Takers, Takers>();
  const renumbered = (c: TakerCell, id: number): TakerCell => {
    if (c.cell === id) return c;
    let out = records.get(c);
    if (!out) {
      const words = c.words?.slice();
      if (words) words[HERD_CELL.cell] = id;
      records.set(c, (out = { ...c, cell: id, slots: c.slots.map(s => ({ ...s, cell: id })), words }));
    }
    return out;
  };
  /** The record of the new cell `id` of the squares `squares`, of the shares those squares held of the records of `old`. */
  const shared = (id: number, squares: number[], old: Map<number, TakerCell>): TakerCell | null => {
    const slots = new Map<number, { of: SlotLife; most: number; members: number; young: number }>();
    for (const s of squares) {
      const rec = old.get(was[s]), held = before.get(was[s])!, j = held.indexOf(s);
      for (const slot of rec?.slots ?? []) {
        const key = rowKey(0, slot.slot, slot.root), part = split(members(slot), held.length, j), all = slot.adults + slot.young;
        const sum = slots.get(key) ?? slots.set(key, { of: slot, most: part, members: 0, young: 0 }).get(key)!;
        if (part > sum.most) { sum.of = slot; sum.most = part; }
        sum.members += part;
        sum.young += all > 0 ? (part * slot.young) / all : 0;
      }
    }
    if (!slots.size) return null;
    const x = squares.map(s => s % w), y = squares.map(s => Math.floor(s / w));
    return {
      cell: id, west: Math.min(...x), north: Math.min(...y), east: Math.max(...x) + 1, south: Math.max(...y) + 1,
      slots: [...slots.values()].map(v => ({ ...v.of, cell: id, young: Math.round(v.young), adults: v.members - Math.round(v.young) })),
    };
  };
  const list = (t: Takers): Takers => {
    let out = lists.get(t);
    if (out) return out;
    const old = indexOf(t).cells, id = (c: number) => stays.get(c)!, stay = (c: number) => stays.has(c);
    const cells = after.flatMap(([cell, squares]) => {
      const from = was[squares[0]], rec = old.get(from);
      const made = stays.get(from) === cell ? rec && renumbered(rec, cell) : shared(cell, squares, old);
      return made ? [made] : [];
    });
    out = {
      cells,
      flows: t.flows.filter(f => stay(f.from) && stay(f.to)).map(f => ({ ...f, from: id(f.from), to: id(f.to) })),
      kills: t.kills.filter(k => stay(k.cell)).map(k => ({ ...k, cell: id(k.cell) })),
    };
    lists.set(t, out);
    lists.set(out, out);
    return out;
  };
  if (lastTakers) lastTakers = list(lastTakers);
  return {
    list,
    rank: (cell, rank) => {
      const held = before.get(cell)!, square = held[rank % held.length], id = now[square], to = after.find(c => c[0] === id)![1];
      return [id, Math.floor(rank / held.length) * to.length + to.indexOf(square)];
    },
  };
}

/** The squares of each cell, ascending (row by row, the order of `split`), of the cell of each square `of`. */
function squaresOfCells(of: Uint32Array): Map<number, number[]> {
  const out = new Map<number, number[]>();
  of.forEach((c, s) => (out.get(c) ?? out.set(c, []).get(c)!).push(s));
  return out;
}

const sameWords = (a: Uint32Array | undefined, b: Uint32Array): boolean => a !== undefined && a.length === b.length && a.every((v, i) => v === b[i]);

/** A list's records by cell, and the lots and kills of each cell. */
export interface TakerIndex { cells: Map<number, TakerCell>; out: Map<number, TakerFlow[]>; into: Map<number, TakerFlow[]>; kills: Map<number, TakerKill[]> }

const indexes = new WeakMap<Takers, TakerIndex>();

/** The index of the list `t`, made once, when first asked. */
export function indexOf(t: Takers): TakerIndex {
  let index = indexes.get(t);
  if (index) return index;
  index = { cells: new Map(t.cells.map(c => [c.cell, c])), out: new Map(), into: new Map(), kills: new Map() };
  const add = <T>(map: Map<number, T[]>, key: number, v: T) => (map.get(key) ?? map.set(key, []).get(key)!).push(v);
  for (const f of t.flows) { add(index.out, f.from, f); add(index.into, f.to, f); }
  for (const k of t.kills) add(index.kills, k.cell, k);
  indexes.set(t, index);
  return index;
}

/** The edges of a cell of the takers (squares from the map's corner) and its number. */
export interface CellBox { cell: number; west: number; north: number; east: number; south: number }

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

/** The animals the kind of slot `s` is drawn as (`pickOf`, by its kind's adult mass and genes, and the herd it keeps: `herdSize`): the one place
 * that tells the animal, for the signs, the walk, the riders and the Animals panel, the same for every member of the kind, young or old. */
export function pickOfSlot(s: { adultKg: number; genes: SlotLife['genes'] }): Pick | null {
  let pick = picks.get(s);
  if (pick === undefined) picks.set(s, (pick = pickOf({ kg: s.adultKg, ...s.genes }, herdSize({ adultKg: s.adultKg, ...s.genes }))));
  return pick;
}
/** The animals told for each slot of a record: told once while the record is held (a cell of the same bytes is the same record). */
const picks = new WeakMap<object, Pick | null>();

/** What a slot's members are on the map: the animals of `pickOfSlot`, none where the eye cannot see its adults (`drawnKind`). Everything the
 * map shows of a kind's animals (their bodies and so their groups, plans, keys and hunts, their signs, their treks) asks this. */
export const bodiesPickOf = (s: { adultKg: number; genes: SlotLife['genes'] }): Pick | null => (drawnKind(s.adultKg) ? pickOfSlot(s) : null);

/** The members of a slot in a frame, whole. */
export const members = (s: SlotLife | undefined) => Math.floor((s?.adults ?? 0) + (s?.young ?? 0));

/** The key of a slot's row: the cell, the slot, and the starting kind the slot descends from. */
export const rowKey = (cell: number, slot: number, root: number) => (cell * KINDS_MOST + root) * HERD_SLOTS + slot;
/** More starting kinds than any world has. */
const KINDS_MOST = 65536;
