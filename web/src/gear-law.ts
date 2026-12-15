// The gears: the one speed the player sets (gear.ts holds the button), the same for a live world and a tape. Pure numbers and words, so the page, the world's
// worker and the tests read the same table. Gear 0 is real time, a year in `YEAR_REAL_S`, and the map shows the seasons; gear 1
// is fast, as fast as the device can (worker-pace.ts), and the map holds one season of the year (between.ts `keepSeason`).
import { YEAR_MONTHS } from './data';

/** How the worker paces the world: the months a second it owes at least (real time's rate: no gear is slower), and whether it
 * steps as fast as the device can (else at the real rate alone). */
export interface Pacing { rate: number; fast: boolean }

/** The time a year of the world takes at real time, s. */
export const YEAR_REAL_S = 120;
/** The months a second of real time. */
export const REAL_RATE = YEAR_MONTHS / YEAR_REAL_S;
/** The gears: their names on the button, and how the worker is paced at each. */
export const GEARS: { name: string; pacing: Pacing }[] = [
  { name: 'real time', pacing: { rate: REAL_RATE, fast: false } },
  { name: 'fast', pacing: { rate: REAL_RATE, fast: true } },
];
/** The fast gear. */
export const GEAR_FAST = GEARS.length - 1;
/** The gear a world or a tape opens at. */
export const GEAR_START = 0;
/** The speed of what an event does after the player's hand (a fire's front, a wave's run, a flood's course) at each gear, scene
 * seconds a real second (scene-clock.ts): events play faster at the fast gear, by a fixed table. */
export const SCENE_SPEEDS = [1, 32];

/** The frames a tape steps in a turn of the page's clock of `dtS` seconds, after `owed` frames were left over (fractions included): at real time its frames come at the world's rate
 * (a year in `YEAR_REAL_S`, the frames `spacingYears` apart); at the fast gear one a turn, as fast as the page draws. Returns the whole frames to step and the fraction left. */
export function tapeFrames(gear: number, dtS: number, owed: number, spacingYears: number): { n: number; owed: number } {
  if (gear === GEAR_FAST) return { n: 1, owed: 0 };
  const due = owed + dtS / (spacingYears * YEAR_REAL_S), n = Math.floor(due);
  return { n, owed: due - n };
}

/** How long a year takes at a pace of `monthsPerS` months a second, in words ("about 6 s a year"); '' where none was measured. */
export function yearWords(monthsPerS: number): string {
  if (!(monthsPerS > 0)) return '';
  const s = YEAR_MONTHS / monthsPerS;
  return s < 1 ? `about ${Math.round(1 / s)} years a second` : `about ${Math.round(s)} s a year`;
}

/** What the button says of a gear of a live world: its name and, in words, how long a year takes at the pace measured. */
export const gearTitle = (gear: number, monthsPerS: number): string => `Speed: ${GEARS[gear].name}${monthsPerS > 0 ? `, ${yearWords(monthsPerS)}` : ''}`;

/** The share of the time at most that the card and the page's thread spend on the frames of the world at the fast gear:
 * a frame is taken no sooner than the time a whole map takes over this share. */
export const FRAME_CARD_SHARE = 0.5;
