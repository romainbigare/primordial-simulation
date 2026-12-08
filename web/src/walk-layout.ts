// How a group's members stand about its middle: a herd grazes spread out and rests close, a pack keeps close, a body alone stands on
// the middle, a group at the water stands along the bank. A member's offset is a function of its rank alone, so it never moves as the
// count changes. The members of a group follow each other by fours: of every four, the first leads and the others stand within a few
// lengths of it (a mother and her young, a pair at a time), so a body born stands up beside a member that is there.
import { unit } from './walk-seed';
import { Company } from './walk-kinds';
import type { V2 } from './walk-types';

/** The offsets of a group's members about its middle, and how far the farthest stands, m. */
export interface Layout { radius: number; at(i: number): V2 }

/** The lengths between neighbours as a herd grazes (least, most: a group draws between them), as a herd rests, as a pack goes about
 * and as a pack rests; and the lengths a follower stands from the member it follows. */
export const HERD_SPACING_LENGTHS = [2, 5], HERD_REST_LENGTHS = 1.5, PACK_SPACING_LENGTHS = 2.5, PACK_REST_LENGTHS = 1.2, FOLLOW_LENGTHS = 1.3;
/** Members that follow each other: every this many ranks, one leads and the rest follow it. */
export const FOLLOW_BY = 4;
/** The radius of the disc of unit area, and the golden angle, rad. */
const UNIT_DISC_RADIUS = 0.5641896, GOLDEN_ANGLE = 2.399963;
/** The lengths between members standing along the bank, the most lanes a row holds, and the most steps a member takes back from the water. */
const BANK_SPACING_LENGTHS = 1.4, BANK_LANES_MOST = 40, BANK_BACK_STEPS = 30;

/** Whether member `i` follows another (and does not lead). */
export const follows = (i: number, size: number): boolean => size > 1 && i % FOLLOW_BY !== 0;

/** The leaders about the middle in a spiral of `spacingM` m between neighbours, the followers about their leader. */
export function cluster(spacingM: number, lengthM: number, size: number, seed: [number, number]): Layout {
  const turn = 2 * Math.PI * unit(seed[0], seed[1], 3), radiusOf = (k: number) => spacingM * UNIT_DISC_RADIUS * Math.sqrt(FOLLOW_BY * k + 0.5);
  const leader = (k: number): V2 => { const a = GOLDEN_ANGLE * k + turn, r = radiusOf(k); return [r * Math.cos(a), r * Math.sin(a)]; };
  return {
    radius: radiusOf(Math.ceil(size / FOLLOW_BY)) + FOLLOW_LENGTHS * lengthM,
    at(i) {
      if (size === 1) return [0, 0];
      const k = Math.floor(i / FOLLOW_BY), base = leader(k);
      if (!follows(i, size)) return base;
      const a = 2 * Math.PI * unit(seed[0], i, 4);
      return [base[0] + FOLLOW_LENGTHS * lengthM * Math.cos(a), base[1] + FOLLOW_LENGTHS * lengthM * Math.sin(a)];
    },
  };
}

/** The layout of a group of company `company` and `size` members of length `lengthM` as it grazes (or goes about) and as it rests,
 * its draw `draw` (0..1) of how far apart a herd keeps. */
export function layoutsOf(company: Company, size: number, lengthM: number, seed: [number, number], draw: number): { about: Layout; rest: Layout } {
  if (company === Company.Alone) { const one = cluster(0, lengthM, 1, seed); return { about: one, rest: one }; }
  const herd = company === Company.Herd, apart = HERD_SPACING_LENGTHS[0] + (HERD_SPACING_LENGTHS[1] - HERD_SPACING_LENGTHS[0]) * draw;
  return {
    about: cluster((herd ? apart : PACK_SPACING_LENGTHS) * lengthM, lengthM, size, seed),
    rest: cluster((herd ? HERD_REST_LENGTHS : PACK_REST_LENGTHS) * lengthM, lengthM, size, seed),
  };
}

/** Members standing along the bank at `at`, facing `heading` (rad, toward the water): in rows along the bank, the first nearest it, the
 * others behind (away from the water), in lanes `BANK_SPACING_LENGTHS` lengths apart; a member whose place is wet (`wet`) steps back
 * from the water, a length at a time, till it is dry. */
export function bank(size: number, lengthM: number, heading: number, at: V2, wet: (x: number, y: number) => boolean): Layout {
  const lanes = Math.min(size, BANK_LANES_MOST), gap = BANK_SPACING_LENGTHS * lengthM, along: V2 = [-Math.sin(heading), Math.cos(heading)], back: V2 = [-Math.cos(heading), -Math.sin(heading)];
  return {
    radius: gap * (Math.max(lanes, Math.ceil(size / lanes)) + BANK_BACK_STEPS),
    at(i) {
      const lane = (i % lanes) - (lanes - 1) / 2, row = Math.floor(i / lanes);
      let back_ = row * gap;
      for (let k = 0; k < BANK_BACK_STEPS && wet(at[0] + along[0] * lane * gap + back[0] * back_, at[1] + along[1] * lane * gap + back[1] * back_); k++) back_ += lengthM;
      return [along[0] * lane * gap + back[0] * back_, along[1] * lane * gap + back[1] * back_];
    },
  };
}

/** The farthest two layouts' members stand from each other's places, m (for the time a regroup takes). */
export const regroupM = (a: Layout, b: Layout): number => a.radius + b.radius;
