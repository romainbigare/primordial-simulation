// The clock of a group's day (walk-spec.ts `GroupSpec`): which bout each stretch of the real clock is, and the blocks and drinks of the day.
// The page shows the light only, so this day is the light part of a true day, from the start of the first active window to the end of the
// last (13.4 h): two windows with a midday between them, in which a group rests in cover (grazers' feeding is bimodal: Owen-Smith 1998,
// from memory). Every number here is a function of the group's seed and the clock alone.
import { DAY_S } from '../between';
import { unit } from '../seed';
import { GroupSpec, boutSOf } from './walk-spec';

/** The windows of a true day (shares of it) in which a group is active: dawn to the morning, and the afternoon to dusk. */
const WINDOWS = [[0.22, 0.42], [0.58, 0.78]];
/** The share of a true day the windows take: all of a kind's feeding lies in them. */
export const WINDOWS_SHARE = 0.4;
/** The share of a true day that is light, from the first window's start to the last one's end, and the length of the walk's day, s. */
const LIGHT_SHARE = WINDOWS[1][1] - WINDOWS[0][0], LIGHT_S = LIGHT_SHARE * DAY_S;
/** The windows as shares of the walk's day. */
const ACTIVE = WINDOWS.map(([a, b]) => [(a - WINDOWS[0][0]) / LIGHT_SHARE, (b - WINDOWS[0][0]) / LIGHT_SHARE]);
/** The blocks of the walk's day (dawn window, midday, dusk window): a group rests in one place a block. */
const BLOCKS = 3;

export class Day {
  readonly boutS: number;
  private readonly slotShift: number;
  private readonly dayShift: number;

  constructor(private spec: Pick<GroupSpec, 'adultKg' | 'seed'>) {
    this.boutS = boutSOf(spec.adultKg);
    this.slotShift = this.boutS * unit(spec.seed[0], spec.seed[1], 96);
    this.dayShift = LIGHT_S * unit(spec.seed[0], spec.seed[1], 97);
  }

  /** The bout that holds real time `t`. */
  slotAt(t: number): number { return Math.floor((t + this.slotShift) / this.boutS); }

  draw(n: number, k: number): number { return unit(this.spec.seed[0] ^ Math.imul(n, 92821), this.spec.seed[1], k); }
  startOf(n: number): number { return n * this.boutS - this.slotShift; }

  /** The key of the place a bout rests at, one for each block of the day, and the window the bout is in (-1: midday). */
  blockOf(n: number): { key: number; window: number } {
    const day = (this.startOf(n) + this.boutS / 2 + this.dayShift) / LIGHT_S, u = day - Math.floor(day);
    const window = ACTIVE.findIndex(([a, b]) => u >= a && u < b), block = window >= 0 ? 2 * window : 1;
    return { window, key: BLOCKS * Math.floor(day) + block };
  }

  /** Whether bout `n` is one of the day's drinks: each day's window and the moment in it drawn, the bout that holds the moment. */
  drinkBout(n: number, drinks: number): boolean {
    const day = Math.floor((this.startOf(n) + this.dayShift) / LIGHT_S);
    for (let d = day - 1; d <= day + 1; d++) {
      const count = Math.floor(drinks) + (unit(d, this.spec.seed[0], 149) < drinks - Math.floor(drinks) ? 1 : 0);
      for (let k = 0; k < count; k++) {
        const [a, b] = ACTIVE[Math.floor(2 * unit(d, this.spec.seed[0], 150 + k)) % 2], moment = (d + a + (b - a) * unit(d, this.spec.seed[1], 160 + k)) * LIGHT_S - this.dayShift;
        if (Math.floor((moment + this.slotShift) / this.boutS) === n) return true;
      }
    }
    return false;
  }
}
