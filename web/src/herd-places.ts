// Where the live map's herds stand, on the CPU, for what the page draws about them by hand (herd-badges.ts), for the
// Animals panel's Find (animals-panel.ts) and for the herds the draw lists (creatures.ts): the same places the GPU draws the
// animals at (web/shaders/lib/herd_marks.wgsl `site_of`, `herd_home` and `member_stands`, lib/herd_way.wgsl `way_at`), from
// the same table of slots (herds.ts `slotTable`). A herd's home is on the lattice of sites the one `site_of` gives to its
// square, slot and rank (a walk by a stride, turned back here); from it the herd goes its way over its home range (herd-way.ts
// `wayAt`). The GPU takes a herd's first home that is dry (`HOME_TRIES` tries in its site cell, the same draws as `home_try`,
// dry as `dry_of`: the liquid over the ground of the tile at the point is under `HIDDEN_M`) and draws no herd that has none.
// The CPU asks the same of the same numbers: `liquid` answers the depth of the liquid at a point from the tiles of the ground
// the page holds (ground.ts `liquidAt`: the tile's heights and ponds read as land.wgsl `read_tile` reads them, the ponds'
// levels of the latest frame where the GPU blends two). Where no tile holds a point (the GPU draws no liquid there either,
// its ground is flat and dry) the home is wet when its whole map square is (earth.ts `wetOf`). The tiles the page holds are
// those of the view and the coarsest, so a herd far from the view is judged by a coarser tile than the one it will be drawn
// by once the view comes near. On its way a herd may cross liquid: its animals hide in it there, member by member, as deep
// as it is (`dry_of` at each foot), and the herd stays the same herd.
import { SITES_SIDE, SLOT_TEXELS, TEXEL, TakerCell, Takers, slotTable } from './herds';
import { WayNumbers, clockOf, lowbias, unit, wayAt } from './herd-way';

/** Mirrors of herd_marks.wgsl: a herd's home's jitter from its site cell's middle, in site cells; the lengths between
 * neighbours in a herd, in body lengths. */
const SITE_JITTER = 0.15, HERD_SPACING = 2.5;
/** The radius of a disc of unit area (herd_marks.wgsl's 0.5641896: a herd of n members spaced `HERD_SPACING` covers n
 * such discs). */
const UNIT_DISC_RADIUS = 0.5641896;
/** The step of the draw that tells which animal a slot's herds are, from rank to rank (herd_marks.wgsl `HERD_STEP`). */
const HERD_STEP = 0.6180339887;
/** Mirrors of herd_marks.wgsl: the tries of a herd's home in its site cell, and the depth of liquid, m, from which an
 * animal hides (a little) and wholly (no herd is there). */
const HOME_TRIES = 3, HIDDEN_M = [0.02, 0.12];
/** The depth of the liquid standing at a point, m from the map's north-west corner (x east, y south), or null where the page
 * holds no tile of the ground there (ground.ts `liquidAt`). */
export type LiquidAt = (x: number, y: number) => number | null;

/** The inverse of odd `a` modulo 2^32 (Newton's iteration: each step doubles the bits that are right). */
function oddInverse(a: number): number {
  let x = a;
  for (let i = 0; i < 5; i++) x = Math.imul(x, 2 - Math.imul(a, x));
  return x >>> 0;
}

/** herd_marks.wgsl `dry_of`: how dry ground is under `depth` m of liquid, 1 dry to 0 hidden (lib/draw.wgsl `ease`, a smooth
 * step between the two depths). */
export function dryOf(depth: number): number {
  const t = Math.min(Math.max((depth - HIDDEN_M[0]) / (HIDDEN_M[1] - HIDDEN_M[0]), 0), 1);
  return 1 - t * t * (3 - 2 * t);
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
 * herd_marks.wgsl `herd_of`), the animal it is drawn as, all its members (one of the two animal-form.ts `pickOf` gives its slot; -1 none baked), its adults' body
 * length, m, its home, m from its square's corner (x east, y south), how wide it spreads, m, the seed of its way, and what
 * its way is made of. */
export interface Herd { sx: number; sy: number; slot: number; rank: number; members: number; drawn: number; animal: number; length: number; home: [number, number]; radius: number; seed: [number, number]; ways: WayNumbers }

/** A herd's home, m from the map's corner (herd_marks.wgsl `herd_home`): the first of its tries in its site cell (column `ix`,
 * row `iy` of the lattice of sites, `sp` m a cell, drawn from `seed`) that is dry ground by `liquid`, else none. `wetSquare`
 * says whether its map square is wet, for a try where `liquid` knows no tile. */
function homeOf(seed: [number, number], ix: number, iy: number, sp: number, liquid: LiquidAt, wetSquare: boolean): [number, number] | null {
  for (let k = 0; k < HOME_TRIES; k++) {
    // (`home_try`: the first near the cell's middle, the others anywhere in it.)
    const [u, v] = k === 0 ? [0.5 + (unit(seed[0], seed[1], 1) - 0.5) * 2 * SITE_JITTER, 0.5 + (unit(seed[0], seed[1], 2) - 0.5) * 2 * SITE_JITTER] : [unit(seed[0], seed[1], 20 + k), unit(seed[0], seed[1], 30 + k)];
    const home: [number, number] = [(ix + u) * sp, (iy + v) * sp], depth = liquid(home[0], home[1]);
    if (dryOf(depth ?? (wetSquare ? Infinity : 0)) > 0) return home;
  }
  return null;
}

/** The herds of the takers `after` (and `before`, the frame before, as the GPU holds them) of a map of `w` x `h` squares of
 * `cellM` m, `slots` slots a square, but those with no dry home (`homeOf`), where `wet` marks the squares that are wet (a byte a
 * square) and `liquid` the depth of the liquid at a point. */
export function herdsOf(before: TakerCell[] | null, after: Takers, w: number, h: number, slots: number, cellM: number, wet: Uint8Array, liquid: LiquidAt): Herd[] {
  // (A herd's place does not depend on the month's kills: none are given.)
  const { table, roams } = slotTable(before, { ...after, kills: [] }, w, h, slots, 0, cellM), sp = cellM / SITES_SIDE, out: Herd[] = [];
  for (let sy = 0; sy < h; sy++) {
    for (let sx = 0; sx < w; sx++) {
      for (let slot = 0; slot < slots; slot++) {
        const at = ((sy * slots + slot) * w + sx) * SLOT_TEXELS * TEXEL, way = ((sy * slots + slot) * w + sx) * TEXEL;
        const now = Math.floor(table[at + 1]), most = Math.floor(Math.max(table[at], table[at + 1]));
        const adult = table[at + TEXEL], size = table[at + TEXEL + 2], first = table[at + 2 * TEXEL], second = table[at + 2 * TEXEL + 1], share = table[at + 2 * TEXEL + 2];
        const shapes = [table[at + TEXEL + 3], table[at + 2 * TEXEL + 3]];
        if (most < 1 || size < 1) continue;
        const spread = HERD_SPACING * adult * UNIT_DISC_RADIUS;
        const ways = { range: roams[way], speed: roams[way + 1], dayM: roams[way + 2] };
        const seed = lowbias(sx, sy, 60 + slot) & 0x7fffffff;
        for (let rank = 0; rank * size < most; rank++) {
          const members = Math.max(0, Math.min(size, now - rank * size)), drawn = Math.min(size, most - rank * size);
          // (`herd_of`: a herd is one animal, the first of its slot's two in the share of its herds the slot's pick gives.)
          const isFirst = Math.fround(Math.fround(unit(seed, 0, 11)) + Math.fround(HERD_STEP * rank)) % 1 < share;
          const animal = isFirst ? first : second, shape = isFirst ? shapes[0] : shapes[1];
          const [cx, cy] = siteOf(sx, sy, slot, rank, slots);
          const home = homeOf([seed, rank], sx * SITES_SIDE + cx, sy * SITES_SIDE + cy, sp, liquid, wet[sy * w + sx] === 1);
          if (!home) continue;
          out.push({ sx, sy, slot, rank, members, drawn, animal, length: adult * shape, home: [home[0] - sx * cellM, home[1] - sy * cellM], radius: spread * Math.sqrt(drawn), seed: [seed, rank], ways });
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
