// The speed button in the middle of the bar (gear-law.ts holds the table): each press goes to the next gear and after the
// last back to real time. A live world has five gears (real time, then shares of the device's most); a tape has five speeds
// of its frames. The button shows the gear at a glance (arrows lit, its name under them) and says in its title how long a year
// takes at the pace measured.
import { GEARS, GEAR_START, TAPE_SPEEDS, TAPE_START, gearTitle } from './gear-law';

/** The names of a tape's speeds on the button, for each of its frames a second. */
const tapeName = (frames: number): string => `×${frames}`;

export class Gear {
  private at = GEAR_START;
  private live = true;
  private arrows: HTMLElement[];
  private name: HTMLElement;

  /** `button` is the gear button; `changed` is told each gear chosen (the page paces its world, or its tape, by it). */
  constructor(private button: HTMLElement, private changed: (gear: number) => void) {
    const row = button.querySelector<HTMLElement>('.arrows')!;
    this.arrows = GEARS.map(() => row.appendChild(document.createElement('i')));
    this.name = button.querySelector<HTMLElement>('.gname')!;
    button.onclick = () => this.next();
  }

  /** The gear the player set, 0..4: of a live world, as `GEARS` has it; of a tape, a step of its speeds. */
  get value(): number { return this.at; }

  /** A tape's speed now, frames a second. */
  get tapeSpeed(): number { return TAPE_SPEEDS[this.at]; }

  /** Take the gears of a live world or of a tape, at the gear it starts at. */
  setMode(live: boolean): void {
    this.live = live;
    this.at = live ? GEAR_START : TAPE_START;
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

  /** Show the gear: its arrows and name; and in the title how long a year takes at the pace measured (`monthsPerS`, 0: not
   * measured), and `note` (a tool in the hand runs the world at real time at most). */
  show(monthsPerS: number, note: string): void {
    const name = this.live ? GEARS[this.at].name : tapeName(TAPE_SPEEDS[this.at]);
    this.arrows.forEach((a, k) => a.classList.toggle('on', k <= this.at));
    this.name.textContent = name;
    this.button.classList.toggle('limited', note !== '');
    this.button.title = `${this.live ? gearTitle(this.at, monthsPerS) : `Speed: ${name} frames a second`}${note ? `. ${note}` : ''} (space: next gear)`;
    this.button.setAttribute('aria-label', `Speed: ${name}`);
  }
}
