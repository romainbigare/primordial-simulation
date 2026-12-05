// Where the live map's herds stand, on the CPU, for what the page draws about them by hand (herd-badges.ts) and for the
// Animals panel's Find (animals-panel.ts): the same places the GPU draws the animals at (web/shaders/lib/herd_marks.wgsl
// `herd_at` and `herd_seen`, lib/wander.wgsl `wander_drift`, lib/draw.wgsl `lowbias`), from the same table of slots
// (herds.ts `slotTable`). A herd's place on the lattice of sites is the one `herd_at` gives to its square, slot and rank
// (the walk by a stride turned back); its home lies near its site cell's middle and it drifts about it with the world's
// time. The GPU draws no herd whose home is under liquid (it tries other homes in its site cell, `HOME_TRIES`); the CPU
// knows only which squares are wet (earth.ts `wetOf`), so it leaves out the herds of wet squares, and a herd of a dry
// square under a pond's liquid is still marked here.
import { SITES_SIDE, SLOT_TEXELS, TEXEL, TakerCell, Takers, slotTable } from './herds';

/** Mirrors of herd_marks.wgsl: a herd's site's jitter from its site cell's middle and its drift from it, in site cells; the
 * lengths between neighbours in a herd, in body lengths; the widest a herd spreads, in site cells. */
const SITE_JITTER = 0.15, HERD_SPACING = 2.5, HERD_RADIUS_MOST = 0.4;
/** Mirror of herd_marks.wgsl: how far a herd drifts from its site, in site cells. */
export const SITE_DRIFT = 0.3;
/** The radius of a disc of unit area (herd_marks.wgsl's 0.5641896: a herd of n members spaced `HERD_SPACING` covers n
 * such discs). */
const UNIT_DISC_RADIUS = 0.5641896;
/** Mirrors of lib/wander.wgsl: the years a drift takes to go once round, least and most. */
const DRIFT_YEARS = [1.0, 2.5];
const TAU = 2 * Math.PI;

/** lib/draw.wgsl `lowbias`: a random word of grid cell (x, y) and stream k. */
export function lowbias(x: number, y: number, k: number): number {
  let h = (Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77) ^ Math.imul(k, 0xc2b2ae3d)) >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d) >>> 0; h ^= h >>> 15; h = Math.imul(h, 0x846ca68b) >>> 0; h ^= h >>> 16;
  return h >>> 0;
}
/** lib/draw.wgsl `unit`: a random number 0..1 of grid cell (x, y) and stream k. */
export const unit = (x: number, y: number, k: number): number => lowbias(x, y, k) / 4294967296;

/** The inverse of odd `a` modulo 2^32 (Newton's iteration: each step doubles the bits that are right). */
function oddInverse(a: number): number {
  let x = a;
  for (let i = 0; i < 5; i++) x = Math.imul(x, 2 - Math.imul(a, x));
  return x >>> 0;
}

/** The site cell, x and y inside its square, that `herd_at` gives to rank `rank` of slot `slot` of square (sx, sy), of
 * `slots` slots a square. */
export function siteOf(sx: number, sy: number, slot: number, rank: number, slots: number): [number, number] {
  const m = SITES_SIDE, mask = m * m - 1, h = lowbias(sx, sy, 51);
  const stride = (h & 2047) * 2 + 1, start = (h >>> 11) & 4095;
  const g = slot * ((m * m) / slots) + rank;
  const local = Math.imul((g - start) & mask, oddInverse(stride)) & mask;
  return [local % m, Math.floor(local / m)];
}

/** A herd of the live map: its square (x, y) and slot, its rank, its members now, the animal most of them are drawn as
 * (animal-form.ts `pickOf`; -1 none baked), its adults' body length, m, its home, m from the map's corner (x east, y
 * south), how wide it spreads, m, and the seed of its drift. */
export interface Herd { sx: number; sy: number; slot: number; rank: number; members: number; animal: number; length: number; home: [number, number]; radius: number; seed: [number, number] }

/** The herds of the takers `after` (and `before`, the frame before, as the GPU holds them) of a map of `w` x `h` squares of
 * `cellM` m, `slots` slots a square, but those of the squares `wet` marks (a byte a square). */
export function herdsOf(before: TakerCell[] | null, after: Takers, w: number, h: number, slots: number, cellM: number, wet: Uint8Array): Herd[] {
  // (A herd's place does not depend on the month's kills: none are given.)
  const table = slotTable(before, { ...after, kills: [] }, w, h, slots, 0).table, sp = cellM / SITES_SIDE, out: Herd[] = [];
  for (let sy = 0; sy < h; sy++) {
    for (let sx = 0; sx < w; sx++) {
      if (wet[sy * w + sx]) continue;
      for (let slot = 0; slot < slots; slot++) {
        const at = ((sy * slots + slot) * w + sx) * SLOT_TEXELS * TEXEL;
        const now = Math.floor(table[at + 1]), most = Math.floor(Math.max(table[at], table[at + 1]));
        const adult = table[at + TEXEL], size = table[at + TEXEL + 2], animal = table[at + 2 * TEXEL], shape = table[at + TEXEL + 3];
        if (most < 1 || size < 1) continue;
        const spread = HERD_SPACING * adult * UNIT_DISC_RADIUS;
        const drift = lowbias(sx, sy, 60 + slot) & 0x7fffffff;
        for (let rank = 0; rank * size < most; rank++) {
          const members = Math.max(0, Math.min(size, now - rank * size));
          if (members <= 0) continue;
          const [cx, cy] = siteOf(sx, sy, slot, rank, slots);
          const home: [number, number] = [
            (sx * SITES_SIDE + cx + 0.5 + (unit(drift, rank, 1) - 0.5) * 2 * SITE_JITTER) * sp,
            (sy * SITES_SIDE + cy + 0.5 + (unit(drift, rank, 2) - 0.5) * 2 * SITE_JITTER) * sp,
          ];
          const radius = Math.min(spread * Math.sqrt(members), HERD_RADIUS_MOST * sp);
          out.push({ sx, sy, slot, rank, members, animal, length: adult * shape, home, radius, seed: [drift, rank] });
        }
      }
    }
  }
  return out;
}

/** Where herd `d`'s middle stands at the world's time `years`, m from the map's corner (lib/wander.wgsl `wander_drift`), on a
 * map of `cellM` m squares. */
export function herdAt(d: Herd, years: number, cellM: number): [number, number] {
  const [a, b] = d.seed, sp = cellM / SITES_SIDE;
  const fract = (v: number) => v - Math.floor(v);
  const period = [31, 32].map(k => DRIFT_YEARS[0] + (DRIFT_YEARS[1] - DRIFT_YEARS[0]) * unit(a, b, k));
  const phase = [33, 34].map(k => unit(a, b, k));
  return [0, 1].map(i => d.home[i] + Math.sin(TAU * fract(years / period[i] + phase[i])) * SITE_DRIFT * sp) as [number, number];
}
