// The takers of a world's cells as the page holds them (wasm/src/lib.rs `takers`, tape/src/herds.rs), and the table the GPU
// draws herds from (web/shaders/lib/herd_marks.wgsl): between two frames each slot of takers of each square holds its members
// before and after, whole, and the page draws each member born or dying at its own moment in between. A slot whose members
// walked over a cell's edge in the gap (the lots the core landed) also holds how many came and how many went, and by which
// side: those members walk across the edge in place of dying in one cell and being born in the next.
import { Genes, Pick, lengthOf, pickOf } from './animal-form';
import { KillPair, TakerKill, assignKills, split } from './kills';
import { WayNumbers, wayNumbers } from './herd-way';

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

/** The sites on a square's side that a herd's place is one of (lib/herd_marks.wgsl `site_of`; a power of two). */
export const SITES_SIDE = 64;
/** The members a herd holds at least, and the sizes it grows through (doubling) as a slot's members outnumber the herds
 * a square's sites hold for it, `SITES_SIDE`² / slots; and the most (lib/herd_marks.wgsl `MEMBERS_MOST`). */
const HERD_SIZE = 12, HERD_SIZE_MOST = 96;
/** The texels a slot takes in the table, side by side (lib/herd_marks.wgsl `SLOT_TEXELS`), and the numbers a texel holds. */
export const SLOT_TEXELS = 5;
export const TEXEL = 4;


/** The members a herd holds in a slot whose most members in a square are `most`: `HERD_SIZE`, doubled as often as the herds a
 * square's sites hold for the slot do not hold them. */
export function herdSize(most: number, herds: number): number {
  let size = HERD_SIZE;
  while (size < HERD_SIZE_MOST && most > herds * size) size *= 2;
  return size;
}

/** What a slot's members are drawn as and how long they are: of the frame that holds some. */
function lookOf(a: TakerSlot | undefined, b: TakerSlot | undefined): { pick: Pick | null; adult: number; young: number } {
  const s = b && b.adults + b.young > 0 ? b : a ?? b!;
  const adult = s.adultKg > 0 ? s.adultKg : s.youngKg / YOUNG_MASS_SHARE;
  const young = s.youngKg > 0 ? s.youngKg : s.adultKg * YOUNG_MASS_SHARE;
  return { pick: pickOf({ kg: adult, ...s.genes }), adult: lengthOf(adult), young: lengthOf(young) };
}
/** The share of an adult's mass a young member weighs, where one of the two groups holds none to say. */
const YOUNG_MASS_SHARE = 0.1;

/** The sides of a cell, as a cell's edge code names them (lib/herd_walks.wgsl `edge_point`). */
const WEST = 0, NORTH = 1, EAST = 2, SOUTH = 3;

/** The edge of cell `a` that faces cell `b`, as one number: the side (`WEST` to `SOUTH`) and four times the side's place in
 * squares (its column for the west and east sides, its row for the north and south). Where `b` lies beside `a` it is
 * the side they share; where it lies on a diagonal, the side of the axis it lies farther off along. */
export function edgeCode(a: TakerCell, b: TakerCell): number {
  const dx = (b.west + b.east - a.west - a.east) / 2, dy = (b.north + b.south - a.north - a.south) / 2;
  const sideways = Math.abs(dx) / (a.east - a.west + b.east - b.west) >= Math.abs(dy) / (a.south - a.north + b.south - b.north);
  const side = sideways ? (dx < 0 ? WEST : EAST) : dy < 0 ? NORTH : SOUTH;
  return side + 4 * Math.round([a.west, a.north, a.east, a.south][side]);
}

/** Of the lots that landed, those that joined slot `slot` of cell `cell` (`into`) or left it (`out`), the cell most of their
 * members came from, or went to, with those members. */
function partners(flows: TakerFlow[], into: boolean): Map<string, { partner: number; members: number }> {
  const sums = new Map<string, Map<number, number>>();
  for (const t of flows) {
    const key = into ? `${t.to}:${t.toSlot}` : `${t.from}:${t.fromSlot}`, other = into ? t.from : t.to;
    const by = sums.get(key) ?? sums.set(key, new Map()).get(key)!;
    by.set(other, (by.get(other) ?? 0) + t.members);
  }
  const best = new Map<string, { partner: number; members: number }>();
  for (const [key, by] of sums) {
    const [partner, members] = [...by].reduce((a, b) => (b[1] > a[1] ? b : a));
    best.set(key, { partner, members: Math.floor(members) });
  }
  return best;
}

/** What `slotTable` makes: the table; the numbers of each slot's ways, `TEXEL` a slot in the order of the table's slots
 * (`WayNumbers`: its range, its walking speed, its day range and its food); and for each square (its column plus `w` times its
 * row) and table row the kills whose hunter is the slot's member of each rank, in the order of the ranks (`windowOf` lists
 * them for the draw); and the row each slot of each cell takes, by the cell, the slot and the starting kind (`rowKey`). */
export interface SlotTable { table: Float32Array; roams: Float32Array; kills: Map<number, Map<number, KillPair[]>>; rows: Map<string, number> }

/** The key of a slot's row in `SlotTable.rows`: the cell, the slot, and the starting kind the slot descends from. */
export const rowKey = (cell: number, slot: number, root: number) => `${cell}:${slot}:${root}`;

/** The numbers of the ways of a slot (herd-way.ts `wayNumbers`), of the frame that holds some, on a map of `cellM` m squares,
 * where a hunter follows the slot of the table's row `prey` (-1: none). */
function slotWays(a: TakerSlot | undefined, b: TakerSlot | undefined, prey: number, cellM: number): WayNumbers {
  const s = b && b.adults + b.young > 0 ? b : a ?? b!;
  const kg = s.adultKg > 0 ? s.adultKg : s.youngKg / YOUNG_MASS_SHARE;
  return wayNumbers(kg, lengthOf(kg), s.roam, s.genes.reach, s.walk, s.genes.strength > 0, prey, cellM);
}

/** The table of slots for the squares `w` x `h` of a map that holds `slots` slots a square: `w` x `SLOT_TEXELS` texels wide and
 * `h` x `slots` high of four-number texels, row by row. Of each slot (a slot
 * that changed its kind in the gap takes a place of its own): its members before and after, whole, and the share of them
 * young; the body length of an adult and a young member (`lengthOf`), m, and the members of its herds; the animals its
 * members are drawn as, their first, their second and the share drawn as the first (`pickOf`; -1 where none is baked);
 * the proportions of the two; the members that walked in over an edge and out over one (the lots the core landed, `after.flows`,
 * as far as the slot's members grew and shrank by them) with the edges they walked by (`edgeCode`); and the members killed in the
 * square and the members that hunt in it (`assignKills`, `after.kills`, drawn for the month `month`). A cell's members are
 * split over its squares one by one: the first that came are the first born, the first that went the first to die, then those that are killed.
 * The squares are `cellM` m wide. */
export function slotTable(before: TakerCell[] | null, after: Takers, w: number, h: number, slots: number, month: number, cellM: number): SlotTable {
  const out = new Float32Array(w * SLOT_TEXELS * h * slots * TEXEL), roams = new Float32Array(w * h * slots * TEXEL);
  const inBefore = new Map((before ?? []).map(c => [c.cell, c]));
  const inAfter = new Map(after.cells.map(c => [c.cell, c]));
  const herds = SITES_SIDE * SITES_SIDE / slots;
  // (A world shown at once has no frame before: nothing walks and nothing is killed.)
  const came = before ? partners(after.flows, true) : new Map<string, { partner: number; members: number }>();
  const went = before ? partners(after.flows, false) : new Map<string, { partner: number; members: number }>();
  const killsOf = new Map<number, TakerKill[]>();
  for (const k of before ? after.kills : []) killsOf.set(k.cell, [...(killsOf.get(k.cell) ?? []), k]);
  const cellOf = (id: number) => inAfter.get(id) ?? inBefore.get(id);
  const drawn: SlotTable['kills'] = new Map();
  const rows: SlotTable['rows'] = new Map();
  for (const i of new Set([...inBefore.keys(), ...inAfter.keys()])) {
    const a = inBefore.get(i), b = inAfter.get(i), cell = (b ?? a)!;
    // The slots of both frames, one entry each by slot and kind; each in a slot of the table of its own.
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
    // The members of each slot before and after, those that walked in over an edge and those that walked out (the first to die).
    const walks = placed.map(({ p, q }) => {
      const [wasAll, isAll] = [members(p), members(q)];
      const arrived = q ? came.get(`${i}:${q.slot}`) : undefined, left = p ? went.get(`${i}:${p.slot}`) : undefined;
      return { wasAll, isAll, arrived, left, nIn: Math.min(arrived?.members ?? 0, Math.max(isAll - wasAll, 0)), nOut: Math.min(left?.members ?? 0, Math.max(wasAll - isAll, 0)) };
    });
    // The prey the cell's hunters follow: its plant-eaters of the most members now.
    const eaters = placed.filter(({ row, q }) => row >= 0 && q && q.genes.strength <= 0 && members(q) > 0);
    const prey = eaters.length ? eaters.reduce((most, e) => (members(e.q) > members(most.q) ? e : most)).row : -1;
    const killed = assignKills(i, squares, killsOf.get(i) ?? [], placed.flatMap(({ row, p, q }, k) => (p && q && row >= 0 ? [{ row, slot: q.slot, was: walks[k].wasAll, is: walks[k].isAll, out: walks[k].nOut }] : [])), month, KILLS_PER_CELL, slots);
    for (const pair of killed.pairs) {
      const at = (Math.round(cell.north) + Math.floor(pair.square / across)) * w + west + (pair.square % across);
      const bySlot = drawn.get(at) ?? drawn.set(at, new Map()).get(at)!;
      bySlot.set(pair.hunterRow, [...(bySlot.get(pair.hunterRow) ?? []), pair]);
    }
    placed.forEach(({ row, p, q }, k) => {
      if (row < 0) return;
      rows.set(rowKey(i, (q ?? p)!.slot, (q ?? p)!.root), row);
      const look = lookOf(p, q), ways = slotWays(p, q, prey, cellM);
      const young = (s: TakerSlot | undefined) => (s && s.adults + s.young > 0 ? s.young / (s.adults + s.young) : NaN);
      const yBefore = young(p), yAfter = young(q);
      const { wasAll, isAll, arrived, left, nIn, nOut } = walks[k];
      const edgeIn = nIn > 0 && cellOf(arrived!.partner) ? edgeCode(cell, cellOf(arrived!.partner)!) : 0;
      const edgeOut = nOut > 0 && cellOf(left!.partner) ? edgeCode(cell, cellOf(left!.partner)!) : 0;
      for (let j = 0; j < squares; j++) {
        const sx = west + (j % across), sy = north + Math.floor(j / across);
        const was = split(wasAll, squares, j), is = split(isAll, squares, j);
        const at = ((sy * slots + row) * w + sx) * SLOT_TEXELS * TEXEL;
        out.set([was, is, Number.isNaN(yBefore) ? yAfter : yBefore, Number.isNaN(yAfter) ? yBefore : yAfter], at);
        const [shape0, shape1] = look.pick ? look.pick.shapes : [1, 1];
        out.set([look.adult, look.young, herdSize(Math.max(was, is), herds), shape0], at + TEXEL);
        out.set(look.pick ? [look.pick.first, look.pick.second, look.pick.share, shape1] : [-1, -1, 1, shape1], at + 2 * TEXEL);
        out.set([split(wasAll + nIn, squares, j) - was, split(isAll + nOut, squares, j) - is, edgeIn, edgeOut], at + 3 * TEXEL);
        out.set([killed.killed.get(row)?.[j] ?? 0, killed.hunting.get(row)?.[j] ?? 0, 0, killed.killedYoung.get(row)?.[j] ?? 0], at + 4 * TEXEL);
        roams.set([ways.range, ways.speed, ways.dayM, ways.feed], ((sy * slots + row) * w + sx) * TEXEL);
      }
    });
  }
  return { table: out, roams, kills: drawn, rows };
}

/** The members of a slot in a frame, whole. */
const members = (s: TakerSlot | undefined) => Math.floor((s?.adults ?? 0) + (s?.young ?? 0));

/** The slots a square holds, as the core says (`meta`'s `herds.slots`; lib/herd_marks.wgsl `SLOTS`). */
export const SLOTS = 8;

/** The squares across and down the window of squares the GPU holds the takers of (lib/herd_marks.wgsl `WINDOW`). */
export const WINDOW = 5;

/** The herds in view the draw lists at most (lib/herd_marks.wgsl `HERDS_LISTED`), and their members at most. */
export const HERDS_LISTED = 1536, MEMBERS_LISTED = 65536;

/** The kills the draw lists at most (lib/herd_walks.wgsl `KILLS_MOST`): each a scene of two animals, a hunter and its prey. */
export const KILLS_MOST = 256;
/** The kills one cell shows in a month, at most: its share of the draw's list when each square of the window is a cell of its own. */
const KILLS_PER_CELL = Math.floor(KILLS_MOST / (WINDOW * WINDOW));
/** The words a kill takes in the draw's list (`windowOf`): its square of the window, its prey's row and its hunter's row in the table
 * (`square | prey << 5 | hunter << 8`), the ranks of the prey and of the hunter in the square, and 1 where the prey is young. */
export const KILL_WORDS_DRAWN = 4;

/** The members that walk across an edge a draw lists at most (one instance each, in the quads of members.wgsl): those
 * of its squares past them are left to be born and to die where they stand. */
export const WALKERS_MOST = 4096;

/** A walker of the draw's list is one 32-bit word (lib/herd_marks.wgsl `walker_of`): the bits of its square of the window, then
 * of its slot, then one bit that is 0 where it came and 1 where it went, and in the rest, how far down those of its slot and
 * square it stands. */
export const WALKER_SQUARE_BITS = 5, WALKER_SLOT_BITS = 3;

/** The part of the table the draw holds: the slots of the squares of the window whose first column and row are `x0`, `y0`, the
 * walkers listed of the `across` x `down` squares in view, and the kills of the window's squares (`KILL_WORDS_DRAWN` words each). */
export interface Window { slots: Float32Array; roams: Float32Array; walkers: Uint32Array; count: number; kills: Uint32Array; killCount: number }

/** The slots of the squares of the window whose first column and row are `x0`, `y0`, from the table `table` of a map `w` squares across
 * that holds `slots` slots a square (`slotTable`): a square after another row by row, in each its slots, in each its texels
 * (none for a square off the map, `rows` squares down). The walkers of the `across` x `down` squares in view are listed, square
 * after square and slot after slot, as many as `WALKERS_MOST` (the rest of a slot's walkers are taken out of its table, where the page
 * draws them as it draws the others that are born and die). */
export function windowOf(made: SlotTable, w: number, rows: number, slots: number, x0: number, y0: number, across: number, down: number): Window {
  const { table, roams, kills } = made;
  const out = new Float32Array(WINDOW * WINDOW * slots * SLOT_TEXELS * TEXEL), row = SLOT_TEXELS * TEXEL;
  const ways = new Float32Array(WINDOW * WINDOW * slots * TEXEL);
  const walkers = new Uint32Array(WALKERS_MOST), killWords = new Uint32Array(KILLS_MOST * KILL_WORDS_DRAWN);
  let count = 0, killCount = 0;
  for (let j = 0; j < WINDOW; j++) {
    for (let i = 0; i < WINDOW; i++) {
      const sx = x0 + i, sy = y0 + j;
      if (sx < 0 || sy < 0 || sx >= w || sy >= rows) continue;
      for (let r = 0; r < slots; r++) {
        const at = ((j * WINDOW + i) * slots + r) * row, from = ((sy * slots + r) * w + sx) * row;
        out.set(table.subarray(from, from + row), at);
        const way = ((sy * slots + r) * w + sx) * TEXEL;
        ways.set(roams.subarray(way, way + TEXEL), ((j * WINDOW + i) * slots + r) * TEXEL);
        // The kills of this slot's hunters, one for each rank that hunts, follow each other in the list.
        const pairs = kills.get(sy * w + sx)?.get(r) ?? [];
        out[at + 4 * TEXEL + 2] = killCount;
        for (const k of pairs) killWords.set([(j * WINDOW + i) | k.preyRow << 5 | k.hunterRow << 8, k.preyRank, k.hunterRank, k.young ? 1 : 0], KILL_WORDS_DRAWN * killCount++);
        for (let kind = 0; kind < 2; kind++) {
          const n = out[at + 3 * TEXEL + kind];
          const listed = i < across && j < down ? Math.min(n, WALKERS_MOST - count) : 0;
          for (let k = 0; k < listed; k++) walkers[count++] = (((k << 1 | kind) << WALKER_SLOT_BITS | r) << WALKER_SQUARE_BITS | (j * WINDOW + i)) >>> 0;
          out[at + 3 * TEXEL + kind] = listed;
        }
      }
    }
  }
  return { slots: out, roams: ways, walkers, count, kills: killWords, killCount };
}
