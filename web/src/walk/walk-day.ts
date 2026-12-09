// The clock of a group's day (walk-spec.ts `GroupSpec`): which bout each stretch of the real clock is, and the blocks and drinks of the day. The
// day on the page's clock has two active windows, one each side of midday, and rest in cover the rest of the time (grazers' feeding is
// bimodal: Owen-Smith 1998, from memory). Every number here is a function of the group's seed and the clock alone.
import { DAY_S } from '../between';
import { unit } from './walk-seed';
import { BLOCKS_A_DAY, GroupSpec, boutSOf } from './walk-spec';

/** The windows of the day (shares of it) in which a group is active: dawn to the morning, and the afternoon to dusk. */
const WINDOWS = [[0.22, 0.42], [0.58, 0.78]];
/** The share of the day the windows take. */
export const WINDOWS_SHARE = 0.4;

export class Day {
  readonly boutS: number;
  private readonly slotShift: number;
  private readonly dayShift: number;

  constructor(private spec: GroupSpec) {
    this.boutS = boutSOf(spec.adultKg);
    this.slotShift = this.boutS * unit(spec.seed[0], spec.seed[1], 96);
    this.dayShift = DAY_S * unit(spec.seed[0], spec.seed[1], 97);
  }

  /** The bout that holds real time `t`. */
  slotAt(t: number): number { return Math.floor((t + this.slotShift) / this.boutS); }

  draw(n: number, k: number): number { return unit(this.spec.seed[0] ^ Math.imul(n, 92821), this.spec.seed[1], k); }
  startOf(n: number): number { return n * this.boutS - this.slotShift; }

  /** The diel block a bout is in (0 dawn window, 1 midday, 2 dusk window, 3 night) and the key of its place of rest. */
  blockOf(n: number): { block: number; key: number; window: number } {
    const day = (this.startOf(n) + this.boutS / 2 + this.dayShift) / DAY_S, u = day - Math.floor(day);
    const window = WINDOWS.findIndex(([a, b]) => u >= a && u < b), block = window >= 0 ? 2 * window : u >= WINDOWS[0][1] && u < WINDOWS[1][0] ? 1 : 3;
    return { block, window, key: BLOCKS_A_DAY * Math.floor(day - WINDOWS[0][0]) + block };
  }

  /** Whether bout `n` is one of the day's drinks: each day's window and the moment in it drawn, the bout that holds the moment. */
  drinkBout(n: number, drinks: number): boolean {
    const day = Math.floor((this.startOf(n) + this.dayShift) / DAY_S);
    for (let d = day - 1; d <= day + 1; d++) {
      const count = Math.floor(drinks) + (unit(d, this.spec.seed[0], 149) < drinks - Math.floor(drinks) ? 1 : 0);
      for (let k = 0; k < count; k++) {
        const [a, b] = WINDOWS[Math.floor(2 * unit(d, this.spec.seed[0], 150 + k)) % 2], moment = (d + a + (b - a) * unit(d, this.spec.seed[1], 160 + k)) * DAY_S - this.dayShift;
        if (Math.floor((moment + this.slotShift) / this.boutS) === n) return true;
      }
    }
    return false;
  }
}
