// The slots of takers of each square the walk is made from, by cell: between the month's two records each slot of each square holds
// its members before and after, whole (who exists, which the walk's groups, walk-timetable.ts, are told); where a member walks is the
// walk's own, on the real clock. A cell has the slots of the kinds of its records: the month's before, the one now, and the one just
// before now where it is neither of these (an edit took from it: a kind that came this month and was killed keeps its slot, and the
// groups that held the dead are still there to find them). A cell is
// made when someone asks for it, from these records, the month's lots and
// kills that touch it, the ways of its kinds and the members tools named dead (walk-holes.ts), and kept while all of these are the
// same: whoever asks again gets the same objects.
import { Pick, lengthOf } from './animal-form';
import { CellBox, Recut, TakerCell, TakerFlow, Takers, bodiesPickOf, cellsOfSquares, indexOf, members, rowKey } from './herds';
import { KillSlot, assignKills, split } from './kills';
import type { SlotLife } from './walk/walk-types';
import type { Moves, WayIndex } from './way-index';
import { Holes } from './walk/walk-holes';

/** A slot of takers of one square as the walk reads it: its square and its row in the table (the slot, or another where two
 * kinds of a cell took the same), the cell, its slot in the core and its starting kind (the names `Slain` and `Victim` give it), the squares its cell has and this one's place among them,
 * its top ranks before and after (before: the month's, or more where an edit just took from it; its counts and the members tools named dead,
 * walk-holes.ts), its members before the gap and after (whole), the share of them young then, the mass of an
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

/** A kill as the walk draws it: the square it is in, the table rows of its prey and its hunter, the hunter's rank in the square, the
 * members of the prey's slot that stood in the square before its month (any of them may be the one caught), the month, the real time
 * its month's list came (s) and its place among the month's kills of its cell. */
export interface KillScene { sx: number; sy: number; preyRow: number; hunterRow: number; hunterRank: number; preyStood: number; month: number; atS: number; n: number }

/** A cell made: the slots of its squares, also by square (`sy` * map width + `sx`), the kills of the month and of the one before, and
 * the row each of its slots takes, by `rowKey`. */
export interface MadeCell { slots: SquareSlot[]; bySquare: Map<number, SquareSlot[]>; kills: KillScene[]; rows: Map<number, number> }

/** The map: squares across and down, a square's side, m, and the slots of takers a square holds. */
export interface MapShape { w: number; h: number; cellM: number; slots: number }

/** One reading of the list: the takers, the number of the reading (the clock the holes are told by) and the real time it came, s. */
export interface Reading { takers: Takers; no: number; atS: number }

/** The readings a frame of cells stands on: the list now, the last of the month before (a world's first list is its own) and of the
 * month before that, the one just before now, and the month. */
export interface Readings { now: Reading; before: Reading; older: Reading; prev: Reading; month: number }

export const NO_SLOTS: readonly SquareSlot[] = [];

/** The kills of one cell the walk takes up in a month, at most (walk-chases.ts plays a few at a time). */
const KILLS_PER_CELL = 8;
/** The share of an adult's mass a young member weighs, where one of the two groups holds none to say. */
const YOUNG_MASS_SHARE = 0.1;

/** A made cell, the reading and the holes it was last found good for, and what it was made from. */
interface Kept { no: number; holes: number; inputs: unknown[]; made: MadeCell }

/** The frames of cells of a world, one for each list read, the members tools named dead, and the cells made so far. */
export class CellStore {
  /** How many lists of takers have been read for this world. */
  received = 0;
  /** The members tools named dead that the world's count has not caught up with, and those it has (walk-holes.ts). */
  readonly holes = new Holes(() => this.received);
  readonly made = new Map<number, Kept>();
  latest: TakerCells | null = null;

  /** The list `takers` of the month `month` of the map `map`, with the ways `ways`, come at real time `atS` (s): the frame of cells
   * now. Nothing is made. */
  take(takers: Takers, month: number, map: MapShape, ways: WayIndex, atS: number): TakerCells {
    const now = { takers, no: ++this.received, atS }, last = this.latest?.readings, same = last?.month === month;
    const before = !last ? now : same ? last.before : last.now, older = !last ? now : same ? last.older : last.before;
    const cells = indexOf(takers).cells;
    this.holes.follow(now.no, (cell, slot, root) => {
      const s = cells.get(cell)?.slots.find(x => x.slot === slot && x.root === root);
      return s ? members(s) : null;
    });
    return (this.latest = new TakerCells(this, { now, before, older, prev: last?.now ?? now, month }, map, ways));
  }

  /** The cells changed (`Recut`): the readings and the holes go over to the cells now. Cells are made again when asked. */
  recut(cells: Recut): void {
    this.holes.recut(cells);
    this.made.clear();
    const last = this.latest;
    if (!last) return;
    const { now, before, older, prev, month } = last.readings, over = (r: Reading): Reading => ({ ...r, takers: cells.list(r.takers) });
    this.latest = last.over({ now: over(now), before: over(before), older: over(older), prev: over(prev), month });
  }

  /** All is let go (a new world). */
  clear(): void { this.received = 0; this.holes.clear(); this.made.clear(); this.latest = null; }
}

/** The cells of one reading of the list. */
export class TakerCells {
  private squares: Int32Array | null = null;

  constructor(private readonly store: CellStore, readonly readings: Readings, readonly map: MapShape, private readonly ways: WayIndex) {}

  /** The cells of the readings `readings`, of the same world. */
  over(readings: Readings): TakerCells { return new TakerCells(this.store, readings, this.map, this.ways); }

  /** The members tools named dead. */
  get holes(): Holes { return this.store.holes; }

  /** The number of the cell of square `at` (-1: it holds no takers before or now). */
  cellAt(at: number): number {
    const { before, prev, now } = this.readings;
    this.squares ??= cellsOfSquares([before, prev, now].flatMap(r => r.takers.cells), this.map.w, this.map.h);
    return this.squares[at] ?? -1;
  }

  /** The slots of square `at` (none: the same empty list), its cell made if it is not yet. */
  square(at: number): readonly SquareSlot[] {
    const id = this.cellAt(at);
    return (id < 0 ? undefined : this.cell(id)?.bySquare.get(at)) ?? NO_SLOTS;
  }

  /** Whether `slots` are those of square `at` now; nothing is made to tell. */
  holdsSquare(at: number, slots: readonly SquareSlot[]): boolean { return this.kept(this.cellAt(at))?.bySquare.get(at) === slots; }

  /** Cell `id` (none: it holds no takers in any of its records). */
  cell(id: number): MadeCell | null {
    const kept = this.kept(id);
    if (kept) return kept;
    const records = this.records(id);
    if (!records.some(r => r)) return null;
    const made = this.make(...records);
    this.store.made.set(id, { no: this.readings.now.no, holes: this.store.holes.version, inputs: this.inputs(id), made });
    return made;
  }

  /** The top ranks of a cell's slot (its members and the holes among them) in the list before this one and in this one. */
  tops(cell: number, slot: number, root: number): { was: number; is: number } {
    const top = (r: Reading) => this.store.holes.topOf(cell, slot, root, members(this.record(r, cell)?.slots.find(s => s.slot === slot && s.root === root)), r.no);
    return { was: top(this.readings.prev), is: top(this.readings.now) };
  }

  private record(r: Reading, id: number): TakerCell | undefined { return indexOf(r.takers).cells.get(id); }

  /** The records cell `id` is made from: the month's before, the one just before now where it is neither that nor the one now, and
   * the one now. */
  records(id: number): [TakerCell | undefined, TakerCell | undefined, TakerCell | undefined] {
    const a = this.record(this.readings.before, id), m = this.record(this.readings.prev, id), b = this.record(this.readings.now, id);
    return [a, m === a || m === b ? undefined : m, b];
  }

  /** The cell made before, where it is still this frame's: what it was made of is the same. */
  private kept(id: number): MadeCell | null {
    const k = this.store.made.get(id), holes = this.store.holes.version;
    if (!k) return null;
    if (k.no === this.readings.now.no && k.holes === holes) return k.made;
    const inputs = this.inputs(id);
    if (inputs.length !== k.inputs.length || inputs.some((v, i) => v !== k.inputs[i])) return null;
    k.no = this.readings.now.no;
    k.holes = holes;
    return k.made;
  }

  /** All that cell `id` is made from: its records, the month's lots that left or joined it (and whether the cell at their other end
   * holds takers), the month's kills of it, the ways of its kinds and its holes. */
  private inputs(id: number): unknown[] {
    const { before, older, now, month } = this.readings, index = indexOf(now.takers);
    const [a, m, b] = this.records(id), out: unknown[] = [a, m, b, this.record(older, id), ...(indexOf(before.takers).kills.get(id) ?? [])];
    for (const f of index.out.get(id) ?? []) out.push('out', f.fromSlot, f.to, f.toSlot, f.members, index.cells.has(f.to));
    for (const f of index.into.get(id) ?? []) out.push('in', f.toSlot, f.from, f.fromSlot, f.members, index.cells.has(f.from));
    const kills = index.kills.get(id) ?? [];
    for (const k of kills) out.push(k.preyGroup, k.eaterGroup, k.members);
    if (kills.length) out.push(month);
    const cell = b ?? m ?? a;
    if (cell) for (const root of new Set([a, m, b].flatMap(r => r?.slots ?? []).map(s => s.root))) {
      const w = this.ways.moves(id, root, middle(cell));
      out.push(w.out, w.outWay[0], w.outWay[1], w.into, w.intoWay[0], w.intoWay[1]);
    }
    const holes = this.store.holes.counted(id, before.no, now.no);
    if (holes) out.push(holes);
    return out;
  }

  private make(a: TakerCell | undefined, m: TakerCell | undefined, b: TakerCell | undefined): MadeCell {
    const cell = (b ?? m ?? a)!, i = cell.cell, { before, prev, now } = this.readings, holes = this.store.holes;
    const placed = slotRows(a, m, b, this.map.slots).map(e => ({ ...e, look: lookOf(e.p ?? e.o, e.q) }));
    const [west, north] = [Math.round(cell.west), Math.round(cell.north)], across = Math.round(cell.east) - west;
    const squares = across * (Math.round(cell.south) - north);
    // A slot's top ranks: its counts with the members tools named dead counted in; the kills vanish from above them, so they pick no hole.
    // (Before is the most of the month's record and of one an edit took from: the groups that held its dead are still there to find them.)
    const topsOf = (p: SlotLife | undefined, o: SlotLife | undefined, q: SlotLife | undefined) => {
      const k = (q ?? o ?? p)!, top = (x: SlotLife | undefined, r: Reading) => holes.topOf(i, k.slot, k.root, members(x), r.no);
      return { was: Math.max(top(p, before), m ? top(o, prev) : 0), is: top(q, now) };
    };
    const made: MadeCell = { slots: [], bySquare: new Map(), kills: [], rows: new Map() };
    // (A kill whose prey or hunter has no bodies is not played: the cell's few are those one can see. The month before's kills are
    // read from the list of its end, against the counts of its start.)
    for (const e of this.monthsOf(i, placed)) {
      for (const [n, pair] of assignKills(north * this.map.w + west, squares, indexOf(e.takers).kills.get(i) ?? [], e.hunts, e.month, KILLS_PER_CELL, this.map.slots).entries()) {
        const hunt = e.hunts.find(h => h.row === pair.preyRow)!;
        made.kills.push({ sx: west + (pair.square % across), sy: north + Math.floor(pair.square / across), preyRow: pair.preyRow, hunterRow: pair.hunterRow, hunterRank: pair.hunterRank, preyStood: split(hunt.was, squares, pair.square), month: e.month, atS: e.atS, n });
      }
    }
    // (The prey a hunter's pack is sized by is all the cell's, seen or not.)
    const prey = placed.flatMap(({ row, p, o, q, look }) => (row >= 0 && (q ?? o ?? p)!.genes.strength <= 0 ? [{ kg: look.adultKg, members: members(q) }] : []));
    const kin = placed.map(e => ({ root: (e.q ?? e.o ?? e.p)!.root, members: members(e.q ?? e.p) }));
    for (const { row, p, o, q, look } of placed) {
      if (row < 0) continue;
      const s = (q ?? o ?? p)!;
      made.rows.set(rowKey(i, s.slot, s.root), row);
      if (!look.pick) continue;
      const shared = this.sharedOf(cell, s, look, look.pick, [p, o, q], kin), top = topsOf(p, o, q), wasAll = members(p), isAll = members(q);
      for (let j = 0; j < squares; j++) {
        const sx = west + (j % across), sy = north + Math.floor(j / across), was = split(wasAll, squares, j), is = split(isAll, squares, j);
        const here = { was: split(top.was, squares, j), is: split(top.is, squares, j) };
        if (Math.max(was, is, here.was, here.is) < 1) continue;
        const { gone, came, ways } = shared, part = (n: number) => split(Math.round(n), squares, j);
        const slot: SquareSlot = {
          sx, sy, row, squares, at: j, top: here, was, is, ...shared.fixed, preyKg: preyKg(prey, s.genes.strength * look.adultKg, squares, j),
          moves: { out: part(gone.members), outWay: gone.way, into: part(came.members), intoWay: came.way },
          ways: { out: part(ways.out), outWay: ways.outWay, into: part(ways.into), intoWay: ways.intoWay },
        };
        made.slots.push(slot);
        const at = sy * this.map.w + sx;
        (made.bySquare.get(at) ?? made.bySquare.set(at, []).get(at)!).push(slot);
      }
    }
    return made;
  }

  /** The months whose kills cell `i` plays, this one first: each with its list of records, the real time it came, and the slots of
   * `placed` that have bodies, with their counts at the month's start and end. (A world's first list is one month's.) */
  private monthsOf(i: number, placed: (SlotRow & { look: Look })[]): { takers: Takers; atS: number; month: number; hunts: KillSlot[] }[] {
    const { before, older, now, month } = this.readings, out = [{ takers: now.takers, atS: now.atS, month, from: before, to: now }];
    if (before !== now) out.push({ takers: before.takers, atS: before.atS, month: month - 1, from: older, to: before });
    return out.map(e => ({
      takers: e.takers, atS: e.atS, month: e.month,
      hunts: placed.flatMap(({ row, p, o, q, look }) => {
        const k = (q ?? o ?? p)!, at = (r: Reading) => members(this.record(r, i)?.slots.find(x => x.slot === k.slot && x.root === k.root));
        return row >= 0 && look.pick ? [{ row, slot: k.slot, was: at(e.from), is: at(e.to) }] : [];
      }),
    }));
  }

  /** What the squares of one slot of cell `cell` have in common: its numbers, the members of the slot that went and came in the
   * month, and its share of its kind's ways (`kin`: the members of each slot of the cell). */
  private sharedOf(cell: TakerCell, s: SlotLife, look: Look, pick: Pick, [p, o, q]: (SlotLife | undefined)[], kin: { root: number; members: number }[]) {
    const index = indexOf(this.readings.now.takers), i = cell.cell;
    const gone = movedOf(index.out.get(i)?.filter(f => f.fromSlot === s.slot), f => f.to, index.cells, cell);
    const came = movedOf(index.into.get(i)?.filter(f => f.toSlot === s.slot), f => f.from, index.cells, cell);
    const mine = kin.filter(o => o.root === s.root), all = mine.reduce((n, o) => n + o.members, 0), share = all > 0 ? members(q ?? o ?? p) / all : 1 / mine.length;
    const w = this.ways.moves(i, s.root, middle(cell));
    // (The share young of the first of these records that holds members of the kind.)
    const young = (...of: (SlotLife | undefined)[]) => { const x = of.find(r => members(r) > 0); return x ? x.young / (x.adults + x.young) : 0; };
    const fixed = {
      cell: i, slot: s.slot, root: s.root, youngWas: young(p, o, q), youngIs: young(q, o, p),
      adultKg: look.adultKg, adultM: look.adult, youngM: look.young, standM: s.standM, first: pick.first, second: pick.second, share: pick.share, shapes: pick.shapes,
      range: Math.min(s.roamM, this.map.cellM / 2), walkMs: s.walkMs, forageMs: s.forageMs, perMJ: s.perMJ, restW: s.restW, keep: s.genes.keep,
      reach: s.genes.reach, strength: s.genes.strength, work: s.work, drinks: s.drinksPerDay, warmMs: s.warmMs, sprintMs: s.sprintMs,
    };
    return { fixed, gone, came, ways: { out: w.out * share, outWay: w.outWay, into: w.into * share, intoWay: w.intoWay } };
  }
}

/** A kind's slot in a cell's records: the month's before (`p`), the one just before now (`o`) and now (`q`), and its row. */
export interface SlotRow { row: number; p: SlotLife | undefined; o: SlotLife | undefined; q: SlotLife | undefined }

/** The slots of a cell's three records, one entry each by slot and kind in the order they came, each in a row of its own of `slots`
 * (-1: none left). */
export function slotRows(a: TakerCell | undefined, m: TakerCell | undefined, b: TakerCell | undefined, slots: number): SlotRow[] {
  const entries = new Map<number, SlotRow>();
  const put = (cell: TakerCell | undefined, at: 'p' | 'o' | 'q') => {
    for (const s of cell?.slots ?? []) {
      const key = rowKey(0, s.slot, s.root);
      let e = entries.get(key);
      if (!e) entries.set(key, (e = { row: -1, p: undefined, o: undefined, q: undefined }));
      e[at] = s;
    }
  };
  put(a, 'p');
  put(m, 'o');
  put(b, 'q');
  const used = new Set<number>();
  return [...entries.values()].map(e => {
    const want = (e.q ?? e.o ?? e.p)!.slot;
    e.row = !used.has(want) ? want : [...Array(slots).keys()].find(r => !used.has(r)) ?? -1;
    used.add(e.row);
    return e;
  });
}

interface Look { pick: Pick | null; adultKg: number; adult: number; young: number }

/** What a slot's members are drawn as and how long they are: of the record that holds some. */
function lookOf(a: SlotLife | undefined, b: SlotLife | undefined): Look {
  const s = b && b.adults + b.young > 0 ? b : a ?? b!;
  const young = s.youngKg > 0 ? s.youngKg : s.adultKg * YOUNG_MASS_SHARE;
  return { pick: bodiesPickOf(s), adultKg: s.adultKg, adult: lengthOf(s.adultKg), young: lengthOf(young) };
}

/** The heaviest prey, kg, of the `prey` of a cell of `squares` squares that stands in its square `j` and weighs no more than `mostKg`
 * (a hunter's strength times its mass; none: 0). */
function preyKg(prey: { kg: number; members: number }[], mostKg: number, squares: number, j: number): number {
  return prey.reduce((most, o) => (o.kg <= mostKg && split(o.members, squares, j) > 0 ? Math.max(most, o.kg) : most), 0);
}

const middle = (c: CellBox): [number, number] => [(c.west + c.east) / 2, (c.north + c.south) / 2];

/** The members of the lots `lots` of a slot of cell `cell`, and the way of the cell most of them went to or came from (`other`; `cells`:
 * those that hold takers now), from the cell's middle to the other's: a unit vector (none: 0, 0). */
function movedOf(lots: TakerFlow[] | undefined, other: (f: TakerFlow) => number, cells: Map<number, TakerCell>, cell: TakerCell): { members: number; way: [number, number] } {
  const best = new Map<number, number>();
  for (const f of lots ?? []) best.set(other(f), (best.get(other(f)) ?? 0) + f.members);
  const [id] = [...best.entries()].sort((a, b) => b[1] - a[1])[0] ?? [];
  const far = id === undefined ? undefined : cells.get(id);
  const dx = far ? middle(far)[0] - middle(cell)[0] : 0, dy = far ? middle(far)[1] - middle(cell)[1] : 0, d = Math.hypot(dx, dy);
  return { members: (lots ?? []).reduce((a, f) => a + f.members, 0), way: d > 0 ? [dx / d, dy / d] : [0, 0] };
}
