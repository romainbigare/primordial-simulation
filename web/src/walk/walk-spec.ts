// What a group is made of (`GroupSpec`) and the numbers of its day that every part of the walk reads: the length of a bout, how far a group
// ranges, how much of its time a kind steps, the strides of a forage. Each part of a group's bouts (walk-day.ts the clock of its day,
// walk-places.ts the ground of it, walk-bouts.ts the plans) reads them from here.
import type { Company } from './walk-kinds';

/** The bout of a mammal of 1 kg, s, and the power of its mass it grows as (Calder 1984: physiological times scale as mass to the
 * quarter; anchored so a 100 kg grazer feeds for about 1.5 h at a stretch). */
const BOUT_1KG_S = 1700;
export const BOUT_EXP = 0.25;
/** The blocks of a day (dawn window, midday, dusk window, night): a group rests in one place a block. */
export const BLOCKS_A_DAY = 4;
/** A group ranges no farther than it walks in this share of one bout (the way has room for its detours). */
const TRAVEL_REACH_SHARE = 0.1;
/** The share of the time a forager steps: a grazer stands and steps in turn, a kind that takes prey patrols walking all the time. */
const GRAZE_STEP_DUTY = 0.5, HUNT_STEP_DUTY = 1;
/** A forager goes in strides: in each `SUB_S` s it stands for part of it and walks for the share of it its kind steps. A forage leg is
 * `LEG_SUBS` of them (`LEG_S` s) long. */
export const SUB_S = 10, LEG_SUBS = 18, LEG_S = SUB_S * LEG_SUBS;

/** What a group is made of: its square (column `sx`, row `sy`, `side` m wide), its slot, its place among the slot's groups, its company
 * and the members it holds at most and their ranks, its draws; its home range's radius, m, its animal (the library's index), whether that
 * animal grazes with its head down, how much of its time its kind steps while it forages, the creep's share of its walk; the mass, kg, and
 * length, m, of an adult and the length of a young member, the height an adult stands, m, its walking speed when the group was made,
 * m/s, the work of its walk, J a m, and its upkeep at rest, W. */
export interface GroupSpec {
  sx: number; sy: number; side: number; slot: number; index: number; company: Company; size: number; ranks: [number, number]; seed: [number, number];
  range: number; animal: number; grazes: boolean; stepDuty: number;
  adultKg: number; adultM: number; youngM: number; standM: number; walkMs: number; perMJ: number; restW: number;
}
/** The share of the time a forager of a kind that takes prey (or not) steps. */
export const stepDutyOf = (hunter: boolean): number => (hunter ? HUNT_STEP_DUTY : GRAZE_STEP_DUTY);

/** The length of a bout of a group of adults of `kg` kg, s. */
export const boutSOf = (kg: number): number => BOUT_1KG_S * Math.pow(Math.max(kg, 1e-6), BOUT_EXP);
/** How far from its home a group of `spec` ranges for its bouts, m: its home range, and no farther than it walks (at `warmMs`, its
 * walk at its full work; none known: `spec.walkMs`) in `TRAVEL_REACH_SHARE` of a bout; none where it cannot walk. */
export const rangeReachM = (spec: Pick<GroupSpec, 'adultKg' | 'range' | 'walkMs'>, warmMs: number): number =>
  spec.walkMs > 0 ? Math.min(spec.range, TRAVEL_REACH_SHARE * boutSOf(spec.adultKg) * (warmMs > 0 ? warmMs : spec.walkMs)) : 0;
