// What the groups of one slot of takers in one square have in common (its `Lot`): how many members a group holds, how many groups
// there are, what each is (`specOf`, from its place `k` among them alone), how far from their homes their bodies go, and how many
// of them a view of the square needs.
import { Company, grazesAt, groupOf } from './walk-kinds';
import { GroupSpec, stepDutyOf } from './walk-spec';
import { reachMostM } from './walk-bouts';
import { lowbias, unit } from '../seed';
import type { SquareSlot } from '../herds';
import type { Body } from './walk-types';

/** The step of the draw that tells which animal a slot's groups are, from group to group (the golden ratio's fraction, which
 * spreads the draws evenly: Weyl 1916). */
const GROUP_STEP = 0.6180339887;
/** A group's middle stays within this many of its range radii of its home (walk-group.ts); its bodies, its members' reach farther. */
const HOME_ROAM_REACH = 1.5;
const FIRST_GROUPS = 64;

/** A slot's groups in one square: the members are split in groups of `size`, `count` of them, whose draws are those of `sq`; the
 * bodies their homes are judged by, and how far from its home a body of any of them may go (`roamM`, m). */
export interface Lot { s: SquareSlot; company: Company; size: number; members: number; count: number; sq: number; bodies: [Body, Body]; roamM: number }

/** The groups of slot `s`, among `slots` of its square, on land `open` (0 closed to 1 open). */
export function lotOf(s: SquareSlot, slots: SquareSlot[], open: number): Lot {
  const { company, size } = groupOf(s, open, preyOf(s, slots)), members = Math.max(s.top.was, s.top.is);
  const body = (shape: number): Body => ({ kg: s.adultKg, lengthM: s.adultM * shape, standM: 0, perMJ: s.perMJ, walkMs: s.walkMs, restW: s.restW });
  const roamM = s.range * HOME_ROAM_REACH + reachMostM(company, size, s.adultM * Math.max(...s.shapes));
  return { s, company, size, members, count: Math.ceil(members / size), sq: lowbias(s.sx, s.sy, 60 + s.row) & 0x7fffffff, bodies: [body(s.shapes[0]), body(s.shapes[1])], roamM };
}

/** The body an adult of group `k` of `lot` has where its home is judged: that of its animal, standing no height (no liquid at all
 * may lie over a home). */
export const homeBody = (lot: Lot, k: number): Body => lot.bodies[drawsFirst(lot.s, lot.sq, k) ? 0 : 1];

/** The heaviest prey, kg, that a taker of `s` can take among `slots` of its square: members of a slot that takes none, no heavier than
 * its strength times its own mass (none: 0). */
function preyOf(s: SquareSlot, slots: SquareSlot[]): number {
  return slots.reduce((most, o) => (o !== s && o.is > 0 && o.strength <= 0 && o.adultKg <= s.strength * s.adultKg ? Math.max(most, o.adultKg) : most), 0);
}

/** Whether group `k` of a slot whose draws are those of `sq` is drawn as the slot's first animal. */
const drawsFirst = (s: Pick<SquareSlot, 'share'>, sq: number, k: number): boolean => (unit(sq, 0, 11) + GROUP_STEP * k) % 1 < s.share;

/** The first group of slot `s`, among its first `FIRST_GROUPS`, that is drawn as the animal the slot's first (`first`) or second is
 * (0 where none is). */
export function firstGroupOf(s: Pick<SquareSlot, 'sx' | 'sy' | 'row' | 'share'>, first: boolean): number {
  const sq = lowbias(s.sx, s.sy, 60 + s.row) & 0x7fffffff;
  for (let k = 0; k < FIRST_GROUPS; k++) if (drawsFirst(s, sq, k) === first) return k;
  return 0;
}

/** Group `k` of `lot`, in squares `side` m wide. */
export function specOf(lot: Lot, k: number, side: number): GroupSpec {
  const { s, company, size, sq } = lot, first = drawsFirst(s, sq, k), animal = first ? s.first : s.second, shape = s.shapes[first ? 0 : 1];
  return {
    sx: s.sx, sy: s.sy, side, slot: s.row, index: k, company, size, ranks: [k * size, (k + 1) * size], seed: [sq, k], range: s.range, animal, grazes: grazesAt(animal),
    stepDuty: stepDutyOf(s.strength > 0), adultKg: s.adultKg, adultM: s.adultM * shape, youngM: s.youngM * shape, standM: s.standM, walkMs: s.walkMs, perMJ: s.perMJ, restW: s.restW,
  };
}

/** How many of `lot`'s groups, from its first, a rectangle of `areaM2` m² of a square of `squareM2` needs so that about `bodiesMost`
 * of their members at most are in it: all of them where all their members there are no more. The homes of the first `k` groups
 * spread evenly over the square for any `k` (R2), so they are an even share of the slot, the same wherever one looks. */
export function groupsFor(lot: Lot, areaM2: number, squareM2: number, bodiesMost: number): number {
  const inside = lot.members * Math.min(areaM2 / squareM2, 1);
  return inside <= bodiesMost ? lot.count : Math.ceil((lot.count * bodiesMost) / inside);
}
