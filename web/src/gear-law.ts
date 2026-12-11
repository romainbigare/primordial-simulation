// The gears: the one speed the player sets (gear.ts holds the button). Pure numbers and words, so the page, the world's
// worker and the tests read the same table. Gear 0 is real time, a year in `YEAR_REAL_S`; gears 1 to 4 are shares of the
// device's most, as the share of the time the world's worker is busy (worker-pace.ts).
import { YEAR_MONTHS } from './data';

/** How the worker paces the world: the months a second it owes at least (gear 0's rate: no gear is slower), and the share of
 * its time it is busy (0..1], or null where it steps at the real rate alone. */
export interface Pacing { rate: number; share: number | null }

/** The time a year of the world takes at real time, s. */
export const YEAR_REAL_S = 120;
/** The months a second of real time. */
export const REAL_RATE = YEAR_MONTHS / YEAR_REAL_S;
/** The gears: their names on the button, and how the worker is paced at each. */
export const GEARS: { name: string; pacing: Pacing }[] = [
  { name: 'real time', pacing: { rate: REAL_RATE, share: null } },
  { name: '25 %', pacing: { rate: REAL_RATE, share: 0.25 } },
  { name: '50 %', pacing: { rate: REAL_RATE, share: 0.5 } },
  { name: '75 %', pacing: { rate: REAL_RATE, share: 0.75 } },
  { name: 'full', pacing: { rate: REAL_RATE, share: 1 } },
];
/** The highest gear. */
export const GEAR_FULL = GEARS.length - 1;
/** The gear a world is shown at when it opens. */
export const GEAR_START = 0;
/** The speed of what an event does after the player's hand (a fire's front, a wave's run, a flood's course) at each gear, scene
 * seconds a real second (scene-clock.ts): events play faster at the faster gears, by a fixed table. */
export const SCENE_SPEEDS = [1, 8, 16, 24, 32];
/** A tape's speeds at each gear, frames a second, and the gear it opens at. */
export const TAPE_SPEEDS = [1, 2, 4, 8, 16];
export const TAPE_START = 2;

/** How long a year takes at a pace of `monthsPerS` months a second, in words ("about 6 s a year"); '' where none was measured. */
export function yearWords(monthsPerS: number): string {
  if (!(monthsPerS > 0)) return '';
  const s = YEAR_MONTHS / monthsPerS;
  return s < 1 ? `about ${Math.round(1 / s)} years a second` : `about ${Math.round(s)} s a year`;
}

/** What the button says of a gear of a live world: its name and, in words, how long a year takes at the pace measured. */
export const gearTitle = (gear: number, monthsPerS: number): string => `Speed: ${GEARS[gear].name}${monthsPerS > 0 ? `, ${yearWords(monthsPerS)}` : ''}`;

/** The share of the time at most that the card and the page's thread spend on the frames of the world at a gear above real time:
 * a frame is taken no sooner than the time a whole map takes over this share. */
export const FRAME_CARD_SHARE = 0.5;
