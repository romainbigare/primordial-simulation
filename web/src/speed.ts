// The speed of play: a button on the bar that says how long a year takes ("24 s per year"), and its panel (panels.ts)
// with a step slower, a step faster, the speed in words ("1 year = 24 s") and a ruler of the steps. A live world's
// speeds are months of the world a second of real time; a tape's are its frames a second.
import { YEAR_MONTHS } from './data';

/** The live world's speeds, months/s (Infinity: as fast as the core steps). */
const LIVE_SPEEDS = [0.25, 0.5, 1, 3, 12, 36, 120, Infinity];
/** The live world's speed when it starts, months/s. */
const LIVE_START = 0.5;
/** A tape's speeds, frames/s. */
const TAPE_SPEEDS = [1, 2, 4, 8, 16, 32];
/** A tape's speed when it opens, frames/s. */
const TAPE_START = 4;
/** The height of the ruler's lowest step and what each step above adds, px. */
const RULER_LOW_PX = 8, RULER_RISE_PX = 2;

/** A number of months or seconds in short words: ¼ and ½ as fractions, others as they are. */
const fraction = (n: number) => ({ 0.25: '¼', 0.5: '½' } as Record<number, string>)[n] ?? String(+n.toFixed(2));

/** What speed `s` of a live world says: on the bar (the number and its line under it), and in the panel (the speed in
 * words, and in months a second). */
function liveWords(s: number): { short: string; under: string; long: string; exact: string } {
  if (s === Infinity) return { short: 'Max', under: 'speed', long: 'As fast as it can', exact: 'no limit' };
  const exact = `${fraction(s)} ${s <= 1 ? 'month' : 'months'} a second`;
  if (s <= YEAR_MONTHS) { const sec = fraction(YEAR_MONTHS / s); return { short: `${sec} s`, under: 'per year', long: `1 year = ${sec} s`, exact }; }
  const years = fraction(s / YEAR_MONTHS);
  return { short: `${years} yr`, under: 'per second', long: `${years} years = 1 s`, exact };
}

/** What speed `s` of a tape says. */
function tapeWords(s: number): { short: string; under: string; long: string; exact: string } {
  return { short: `×${s}`, under: 'speed', long: `×${s}`, exact: `${s} ${s === 1 ? 'frame' : 'frames'} a second` };
}

export class Speed {
  private steps = LIVE_SPEEDS;
  private at = 0;
  private live = true;

  /** `button` opens the panel `card`; `changed` takes each new speed chosen. */
  constructor(private button: HTMLElement, private card: HTMLElement, private changed: (s: number) => void) {
    card.querySelector<HTMLElement>('.slower')!.onclick = () => this.step(-1);
    card.querySelector<HTMLElement>('.faster')!.onclick = () => this.step(1);
  }

  /** The speed now: months/s for a live world, frames/s for a tape. */
  get value(): number { return this.steps[this.at]; }

  /** Take the speeds of a live world or a tape, at its starting speed. */
  setMode(live: boolean): void {
    this.live = live;
    this.steps = live ? LIVE_SPEEDS : TAPE_SPEEDS;
    this.at = this.steps.indexOf(live ? LIVE_START : TAPE_START);
    this.card.querySelector('.ruler')!.replaceChildren(...this.steps.map((_, k) => {
      const bar = document.createElement('i');
      bar.style.height = `${RULER_LOW_PX + k * RULER_RISE_PX}px`;
      return bar;
    }));
    this.show();
  }

  /** One step slower (-1) or faster (1), within the steps. */
  step(by: number): void {
    const to = Math.min(Math.max(this.at + by, 0), this.steps.length - 1);
    if (to === this.at) return;
    this.at = to;
    this.show();
    this.changed(this.value);
  }

  private show(): void {
    const w = (this.live ? liveWords : tapeWords)(this.value);
    this.button.querySelector('.num')!.textContent = w.short;
    this.button.querySelector('.lb')!.textContent = w.under;
    this.button.setAttribute('aria-label', `Speed: ${w.long}`);
    this.card.querySelector('.long')!.textContent = w.long;
    this.card.querySelector('.exact')!.textContent = w.exact;
    this.card.querySelector<HTMLButtonElement>('.slower')!.disabled = this.at === 0;
    this.card.querySelector<HTMLButtonElement>('.faster')!.disabled = this.at === this.steps.length - 1;
    this.card.querySelectorAll('.ruler i').forEach((b, k) => b.classList.toggle('on', k <= this.at));
  }
}
