// The gears: the one speed the player sets (gear.ts holds the button), the same for a live world and a tape. Pure numbers and words, so the page, the world's
// worker and the tests read the same table. Gear 0 is real time, a year in `YEAR_REAL_S`, and the map shows the seasons; gear 1
// is fast, as fast as the device can (worker-pace.ts), and the map holds one season of the year (between.ts `keepSeason`).
import { YEAR_MONTHS } from './data';

/** How the worker paces the world: the months a second it owes at least (real time's rate: no gear is slower), and whether it
 * steps as fast as the device can (else at the real rate alone). */
export interface Pacing { rate: number; fast: boolean }

/** The time a year of the world takes at real time, s. */
export const YEAR_REAL_S = 240;
/** The months a second of real time. */
export const REAL_RATE = YEAR_MONTHS / YEAR_REAL_S;
/** Milliseconds per month at real time, shared by playback and the seasonal blend. */
export const MONTH_MS = 1000 / REAL_RATE;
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

/** One turn of a tape's play. `years` are the years of its frames, `frame` the one shown, `playYear` the time the play has run to (years) and `dtS` the seconds since the last turn. At real time the world's
 * time runs at its real rate (a year in `YEAR_REAL_S`) and the frame is the last one at or before it, whatever the spacing of the frames; at the fast gear the next frame comes, a frame a turn, as fast as the page draws.
 * Returns the frame to show and the time the play has run to. */
export function tapeStep(gear: number, years: number[], frame: number, playYear: number, dtS: number): { frame: number; playYear: number } {
  const last = years.length - 1;
  if (gear === GEAR_FAST) { const next = Math.min(frame + 1, last); return { frame: next, playYear: years[next] }; }
  const at = Math.max(playYear, years[frame]) + dtS / YEAR_REAL_S;
  let f = frame;
  while (f < last && years[f + 1] <= at + 1e-9) f++;
  return { frame: f, playYear: at };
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
