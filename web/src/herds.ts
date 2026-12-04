// The takers of a world's cells as the page holds them (wasm/src/lib.rs `takers`, tape/src/herds.rs), and the table the GPU
// draws herds from (web/shaders/herds.wgsl): between two frames each slot of takers of each square holds its members
// before and after, whole, and the page draws each member born or dying at its own moment in between.
import { Genes, Pick, lengthOf, pickOf } from './animal-form';

/** The record sizes of the takers' list, as the core says (`meta`'s `herds`): words a cell, words a slot, slots a cell. */
export interface Words { cell_words: number; slot_words: number; slots: number }
/** A slot of takers of a cell: its slot, the starting kind it descends from, its adults and young (members), their
 * living mass each, kg, and its kind's genes the animal is told by (animal-form.ts: all but the mass). */
export interface TakerSlot { slot: number; root: number; adults: number; young: number; adultKg: number; youngKg: number; genes: Omit<Genes, 'kg'> }
/** The cell `cell` of the map, its edges in squares, and its slots of takers. */
export interface TakerCell { cell: number; west: number; north: number; east: number; south: number; slots: TakerSlot[] }

/** Read the takers' list `bytes` (tape/src/herds.rs). */
export function readTakers(bytes: Uint8Array, words: Words): TakerCell[] {
  if (bytes.length < 4) return [];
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
      slots.push({ slot: u(at), root: u(at + 1), adults: f(at + 2), young: f(at + 3), adultKg: f(at + 4), youngKg: f(at + 5), genes: { reach: f(at + 6), keep: f(at + 7), coat: f(at + 8), enzyme: f(at + 9) } });
    }
    cells.push(cell);
  }
  return cells;
}

/** The sites on a square's side that a herd's place is one of (herds.wgsl `herd_at`; a power of two). */
export const SITES_SIDE = 64;
/** The members a herd holds at least, and the sizes it grows through (doubling) as a slot's members outnumber the herds
 * a square's sites hold for it, `SITES_SIDE`² / slots; and the most (herds.wgsl `MEMBERS_MOST`). */
const HERD_SIZE = 12, HERD_SIZE_MOST = 96;
/** The texels a slot takes in the table, side by side (herds.wgsl `SLOT_TEXELS`), and the numbers a texel holds. */
export const SLOT_TEXELS = 4;
const TEXEL = 4;

/** The share of the members of a slot of `n` whole members that stand in square `j` of the `q` squares of its cell:
 * member r stands in square r mod q. */
const split = (n: number, q: number, j: number) => (n > j ? Math.floor((n - 1 - j) / q) + 1 : 0);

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

/** The table of slots (herds.wgsl `slot_of`) for the squares `w` x `h` of a map that holds `slots` slots a square: a
 * texture `w` x `SLOT_TEXELS` texels wide and `h` x `slots` high of four-number texels, row by row. Of each slot (a slot
 * that changed its kind in the gap takes a place of its own): its members before and after, whole, and the share of them
 * young; the body length of an adult and a young member (`lengthOf`), m, and the members of its herds; the animals its
 * members are drawn as, their first, their second and the share drawn as the first (`pickOf`; -1 where none is baked);
 * and the proportions of the two. A cell's members are split over its squares one by one. */
export function slotTable(before: TakerCell[] | null, after: TakerCell[], w: number, h: number, slots: number): Float32Array {
  const out = new Float32Array(w * SLOT_TEXELS * h * slots * TEXEL);
  const inBefore = new Map((before ?? []).map(c => [c.cell, c]));
  const inAfter = new Map(after.map(c => [c.cell, c]));
  const herds = SITES_SIDE * SITES_SIDE / slots;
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
    for (const { row, p, q } of placed) {
      if (row < 0) continue;
      const look = lookOf(p, q);
      const members = (s: TakerSlot | undefined) => Math.floor((s?.adults ?? 0) + (s?.young ?? 0));
      const young = (s: TakerSlot | undefined) => (s && s.adults + s.young > 0 ? s.young / (s.adults + s.young) : NaN);
      const yBefore = young(p), yAfter = young(q);
      for (let j = 0; j < squares; j++) {
        const sx = west + (j % across), sy = north + Math.floor(j / across);
        const was = split(members(p), squares, j), is = split(members(q), squares, j);
        const at = ((sy * slots + row) * w + sx) * SLOT_TEXELS * TEXEL;
        out.set([was, is, Number.isNaN(yBefore) ? yAfter : yBefore, Number.isNaN(yAfter) ? yBefore : yAfter], at);
        out.set([look.adult, look.young, herdSize(Math.max(was, is), herds), 0], at + TEXEL);
        out.set(look.pick ? [look.pick.first, look.pick.second, look.pick.share, 0] : [-1, -1, 1, 0], at + 2 * TEXEL);
        out.set(look.pick ? [...look.pick.shapes, 0, 0] : [1, 1, 0, 0], at + 3 * TEXEL);
      }
    }
  }
  return out;
}
