// Where the live map's herds stand, on the CPU, for what the page draws about them by hand (herd-badges.ts), for the
// Animals panel's Find (animals-panel.ts) and for the herds the draw lists (creatures.ts): the same places the GPU draws the
// animals at (web/shaders/lib/herd_marks.wgsl `site_of`, `home_try` and `member_stands`, lib/herd_way.wgsl `way_at`), from
// the same table of slots (herds.ts `slotTable`). A herd's home is on the lattice of sites the one `site_of` gives to its
// square, slot and rank (a walk by a stride, turned back here), near its site cell's middle; from it the herd goes its way
// over its home range (herd-way.ts `wayAt`). The GPU draws no herd whose home is under liquid (it tries other homes in its
// site cell, `HOME_TRIES`); the CPU knows only which squares are wet (earth.ts `wetOf`), so it leaves out the herds of wet
// squares, and a herd of a dry square whose first home is under a pond's liquid is still marked here at that home.
import { SITES_SIDE, SLOT_TEXELS, TEXEL, TakerCell, Takers, slotTable } from './herds';
import { WayNumbers, clockOf, lowbias, unit, wayAt } from './herd-way';

/** Mirrors of herd_marks.wgsl: a herd's home's jitter from its site cell's middle, in site cells; the lengths between
 * neighbours in a herd, in body lengths. */
const SITE_JITTER = 0.15, HERD_SPACING = 2.5;
/** The radius of a disc of unit area (herd_marks.wgsl's 0.5641896: a herd of n members spaced `HERD_SPACING` covers n
 * such discs). */
const UNIT_DISC_RADIUS = 0.5641896;

/** The inverse of odd `a` modulo 2^32 (Newton's iteration: each step doubles the bits that are right). */
function oddInverse(a: number): number {
  let x = a;
  for (let i = 0; i < 5; i++) x = Math.imul(x, 2 - Math.imul(a, x));
  return x >>> 0;
}

/** The site cell, x and y inside its square, that `site_of` gives to rank `rank` of slot `slot` of square (sx, sy), of
 * `slots` slots a square. */
export function siteOf(sx: number, sy: number, slot: number, rank: number, slots: number): [number, number] {
  const m = SITES_SIDE, mask = m * m - 1, h = lowbias(sx, sy, 51);
  const stride = (h & 2047) * 2 + 1, start = (h >>> 11) & 4095;
  const g = slot * ((m * m) / slots) + rank;
  const local = Math.imul((g - start) & mask, oddInverse(stride)) & mask;
  return [local % m, Math.floor(local / m)];
}

/** A herd of the live map: its square (x, y) and slot, its rank, its members now and those the draw holds (of both frames,
 * herd_marks.wgsl `herd_of`), the animal most of them are drawn as (animal-form.ts `pickOf`; -1 none baked), its adults' body
 * length, m, its home, m from its square's corner (x east, y south), how wide it spreads, m, the seed of its way, and what
 * its way is made of. */
export interface Herd { sx: number; sy: number; slot: number; rank: number; members: number; drawn: number; animal: number; length: number; home: [number, number]; radius: number; seed: [number, number]; ways: WayNumbers }

/** The herds of the takers `after` (and `before`, the frame before, as the GPU holds them) of a map of `w` x `h` squares of
 * `cellM` m, `slots` slots a square, but those of the squares `wet` marks (a byte a square). */
export function herdsOf(before: TakerCell[] | null, after: Takers, w: number, h: number, slots: number, cellM: number, wet: Uint8Array): Herd[] {
  // (A herd's place does not depend on the month's kills: none are given.)
  const { table, roams } = slotTable(before, { ...after, kills: [] }, w, h, slots, 0, cellM), sp = cellM / SITES_SIDE, out: Herd[] = [];
  for (let sy = 0; sy < h; sy++) {
    for (let sx = 0; sx < w; sx++) {
      if (wet[sy * w + sx]) continue;
      for (let slot = 0; slot < slots; slot++) {
        const at = ((sy * slots + slot) * w + sx) * SLOT_TEXELS * TEXEL, way = ((sy * slots + slot) * w + sx) * TEXEL;
        const now = Math.floor(table[at + 1]), most = Math.floor(Math.max(table[at], table[at + 1]));
        const adult = table[at + TEXEL], size = table[at + TEXEL + 2], animal = table[at + 2 * TEXEL], shape = table[at + TEXEL + 3];
        if (most < 1 || size < 1) continue;
        const spread = HERD_SPACING * adult * UNIT_DISC_RADIUS;
        const ways = { range: roams[way], speed: roams[way + 1], dayM: roams[way + 2] };
        const seed = lowbias(sx, sy, 60 + slot) & 0x7fffffff;
        for (let rank = 0; rank * size < most; rank++) {
          const members = Math.max(0, Math.min(size, now - rank * size)), drawn = Math.min(size, most - rank * size);
          const [cx, cy] = siteOf(sx, sy, slot, rank, slots);
          const home: [number, number] = [
            (cx + 0.5 + (unit(seed, rank, 1) - 0.5) * 2 * SITE_JITTER) * sp,
            (cy + 0.5 + (unit(seed, rank, 2) - 0.5) * 2 * SITE_JITTER) * sp,
          ];
          out.push({ sx, sy, slot, rank, members, drawn, animal, length: adult * shape, home, radius: spread * Math.sqrt(drawn), seed: [seed, rank], ways });
        }
      }
    }
  }
  return out;
}

/** Where herd `d`'s middle stands at the world's time `years` and the page's real time `ms` (performance's ms), m from the
 * map's corner, on a map of `cellM` m squares (herd-way.ts `wayAt`). */
export function herdAt(d: Herd, years: number, ms: number, cellM: number): [number, number] {
  const [day, seconds] = clockOf(ms), { at } = wayAt(d.seed, d.home, cellM, d.ways, years, day, seconds);
  return [d.sx * cellM + at[0], d.sy * cellM + at[1]];
}
