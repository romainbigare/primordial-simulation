// The speed button in the middle of the bar (gear-law.ts holds the table): each press goes to the next gear and after the
// last back to real time. A live world and a tape have the same two gears (real time, and fast: as fast as the device can). The
// button shows the gear at a glance (a dial: its arc lit up to the gear and its needle on it, its name under it) and says in its title how long a year
// takes at the pace measured.
import { GEARS, GEAR_START, gearTitle } from './gear-law';

/** The dial's box (svg units), the radius of its arc and of its needle, and the gap left between two parts of the arc (radians). */
const DIAL_W = 44, DIAL_H = 25, DIAL_R = 17, NEEDLE_R = 11, ARC_GAP = 0.06;
const SVG = 'http://www.w3.org/2000/svg';

/** An element of the dial, with its attributes. */
function svg(tag: string, attrs: Record<string, string | number>): SVGElement {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

export class Gear {
  private at = GEAR_START;
  private parts: SVGElement[];
  private needle: SVGElement;
  private name: HTMLElement;

  /** `button` is the gear button; `changed` is told each gear chosen (the page paces its world, or its tape, by it). */
  constructor(private button: HTMLElement, private changed: (gear: number) => void) {
    // (A half circle open below, cut in one part a gear, left to right; the needle turns about its middle to the middle of the gear's part.)
    const dial = button.querySelector<HTMLElement>('.dial')!.appendChild(svg('svg', { viewBox: `0 0 ${DIAL_W} ${DIAL_H}`, 'aria-hidden': 'true' }));
    const cx = DIAL_W / 2, cy = DIAL_H - 4, part = Math.PI / GEARS.length, at = (a: number, r: number) => `${cx + r * Math.cos(a)} ${cy + r * Math.sin(a)}`;
    this.parts = GEARS.map((_, k) => {
      const from = Math.PI + k * part + ARC_GAP, to = Math.PI + (k + 1) * part - ARC_GAP;
      return dial.appendChild(svg('path', { class: 'part', d: `M${at(from, DIAL_R)} A${DIAL_R} ${DIAL_R} 0 0 1 ${at(to, DIAL_R)}` }));
    });
    this.needle = dial.appendChild(svg('g', { class: 'needle' }));
    this.needle.appendChild(svg('line', { x1: cx, y1: cy, x2: cx + NEEDLE_R, y2: cy }));
    this.needle.appendChild(svg('circle', { cx, cy, r: 3 }));
    this.needle.style.transformOrigin = `${cx}px ${cy}px`;
    this.name = button.querySelector<HTMLElement>('.gname')!;
    button.onclick = () => this.next();
    this.show(0, '');
  }

  /** The gear the player set, as `GEARS` has it. */
  get value(): number { return this.at; }

  /** Back to the gear a world or a tape opens at. */
  reset(): void {
    this.at = GEAR_START;
    this.show(0, '');
  }

  /** The next gear, and back to the first after the last. */
  next(): void { this.set((this.at + 1) % GEARS.length); }

  /** Take gear `n`, if it is one and not the one set. */
  set(n: number): void {
    if (n === this.at || n < 0 || n >= GEARS.length) return;
    this.at = n;
    this.show(0, '');
    this.changed(n);
  }

  /** Show the gear: its dial and name; and in the title how long a year takes at the pace measured (`monthsPerS`, 0: not
   * measured), and `note` (a tool in the hand runs the world at real time at most). */
  show(monthsPerS: number, note: string): void {
    this.parts.forEach((p, k) => p.classList.toggle('on', k <= this.at));
    this.needle.style.transform = `rotate(${180 + (180 * (this.at + 0.5)) / GEARS.length}deg)`;
    this.name.textContent = GEARS[this.at].name;
    this.button.classList.toggle('limited', note !== '');
    this.button.title = `${gearTitle(this.at, monthsPerS)}${note ? `. ${note}` : ''} (space: next speed)`;
    this.button.setAttribute('aria-label', `Speed: ${GEARS[this.at].name}`);
  }
}
