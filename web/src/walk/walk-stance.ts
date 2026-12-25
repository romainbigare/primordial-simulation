// The group has a way; each member has a stance of its own: how far it turns from the group's way, how far it stands from the
// next at the water, how big it is and where in its stride it walks. Each is a draw of the group's seed, the member's rank and (but
// for what stays with a member for life) the bout: a function of those alone, so any moment can be asked at once. The code that
// makes places and headings asks here and nowhere else (walk-bouts.ts, walk-group.ts, walk-forage.ts).
import { unit } from '../seed';
import { memberSalt } from './walk-idle';

/** The most a member at rest lies or stands turned from the group's way, rad: widely spread, with a weak lean to the way. */
const REST_TURN_MOST = 2.4;
/** The most a grazer that has not stepped yet stands turned from the group's way, rad. */
const GRAZE_TURN_MOST = 2;
/** The most a drinker stands turned from the way to the water, rad: enough that the 8 headings of the sprites show it. */
const DRINK_TURN_MOST = 0.65;
/** The lengths from a lane at the water to the next, least and most: wider than a body turned `DRINK_TURN_MOST` reaches to its side. */
const LANE_GAP_LENGTHS = [1.1, 1.9];
/** A member's length is its age's times 1 and up to this share either way (the spread of adult body length of one sex is a
 * few in a hundred: McKellar and Hendry 2009). */
const LENGTH_SPREAD = 0.07;
/** The streams of the draws (seed.ts `unit`). */
const TURN_STREAM = 220, LANE_STREAM = 221, SIZE_STREAM = 222, STRIDE_STREAM = 223;

/** The turns a stance is asked for: what a member does where it stands. */
export const enum Stance { Rest, Graze, Drink }
const TURN_MOST_OF = [REST_TURN_MOST, GRAZE_TURN_MOST, DRINK_TURN_MOST];

/** How far the member of rank `rank` stands turned from the group's way in bout `bout`, rad. */
export const turnOf = (seed: number, rank: number, bout: number, stand: Stance): number =>
  (2 * unit(seed, memberSalt(rank, bout), TURN_STREAM) - 1) * TURN_MOST_OF[stand];

/** The lengths from the lane of the member of rank `rank` to the next lane at the water, in bout `bout`. */
export const laneGapOf = (seed: number, rank: number, bout: number): number =>
  LANE_GAP_LENGTHS[0] + (LANE_GAP_LENGTHS[1] - LANE_GAP_LENGTHS[0]) * unit(seed, memberSalt(rank, bout), LANE_STREAM);

/** The share of its age's length a member of rank `rank` is, all its life. */
export const lengthShareOf = (seed: number, rank: number): number => 1 + (2 * unit(seed, rank, SIZE_STREAM) - 1) * LENGTH_SPREAD;

/** Where in its stride the member of rank `rank` walks, strides (0..1): no two keep step. */
export const stridePhaseOf = (seed: number, rank: number): number => unit(seed, rank, STRIDE_STREAM);
