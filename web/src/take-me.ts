// The Animals panel's three buttons (animals-panel.ts): "A hunt", "At the water", "A big herd". A press sets the world to real time,
// searches the walk in steps, a frame's share at a time (walk/walk-seek.ts, walk/walk-budget.ts `SEEK_MS`), and flies the map to what it finds; a second press of the same
// button goes to another. Where no hunter of an animal one can see lives, the hunt's button is grey.
import { between } from './between';
import { Budget, SEEK_MS } from './walk/walk-budget';
import { SEEN_FROM_CSS_PX } from './live-lod';
import { schedule } from './schedule';
import { seekDrink, seekHerd, seekHunt, type Seek, type Seen } from './walk/walk-seek';
import type { Hunt } from './walk/walk-chases';
import type { WalkSource } from './walk-source';
import type { V2 } from './walk/walk-types';

/** A search looks again this often, ms, and gives up after this long, ms. */
const STEP_MS = 30, GIVE_UP_MS = 30000;
/** A herd or an animal is shown at least this many of its lengths across (Find and a herd's mark, animals-panel.ts, and the buttons). */
export const HERD_LENGTHS_SHOWN = 12;
/** A hunt's view holds its two animals with this much room about them. */
const HUNT_ROOM = 1.3;
/** The least length the animals of a hunt or a drink are drawn at, css px: the pose tells what they do. A herd's need only be seen
 * (`SEEN_FROM_CSS_PX`). */
const DOING_PX = 40;

/** What a button finds. */
type Wish = 'hunt' | 'water' | 'herd';
const NOT_FOUND: Record<Wish, string> = { hunt: 'No hunt to see now. Try again soon.', water: 'No animal drinks in the next minute.', herd: 'No herd to see now.' };
const TAKE_LABELS: Record<Wish, string> = { hunt: 'A hunt', water: 'At the water', herd: 'A big herd' };
const NO_HUNTERS_HERE = 'No hunters live here now';

/** Fly the map to the places `points` (m from the map's corner; the first matters most) seen `wide` m across, or closer where that takes
 * fewer than `leastPerM` css px a metre. */
export type LookAt = (points: V2[], wide: number, leastPerM?: number) => void;

export class TakeMe {
  private task = 0;
  /** What each button showed last: a second press goes to another. */
  private last = { hunt: '', water: -1, herd: -1 };

  constructor(private root: HTMLElement, private walk: WalkSource, private look: LookAt, private centre: () => V2, private realTime: () => void) {
    for (const b of this.buttons()) b.addEventListener('click', () => this.press(b.dataset.take as Wish));
  }

  private buttons(): HTMLButtonElement[] { return [...this.root.querySelectorAll<HTMLButtonElement>('[data-take]')]; }

  /** Whether a hunter of an animal one can see lives on the island: the hunt's button is grey where none does. */
  hunters(any: boolean): void {
    const b = this.buttons().find(b => b.dataset.take === 'hunt')!;
    b.disabled = !any;
    b.textContent = any ? TAKE_LABELS.hunt : NO_HUNTERS_HERE;
  }

  /** A new world: what was shown of the last is let go. */
  clear(): void { schedule.cancel(this.task); this.last = { hunt: '', water: -1, herd: -1 }; this.say(''); }

  private say(words: string): void {
    const note = this.root.querySelector<HTMLElement>('#take-note')!;
    note.textContent = words;
    note.hidden = !words;
  }

  private press(wish: Wish): void {
    schedule.cancel(this.task);
    this.realTime();
    const table = this.walk.walk(between.now().ms / 1000), nav = this.walk.ground();
    if (!table || !nav) return this.say(NOT_FOUND[wish]);
    const mid = this.centre();
    const seek: Seek<Hunt | Seen | null> = wish === 'hunt' ? seekHunt(table, this.walk.stories, nav, mid, this.last.hunt)
      : wish === 'water' ? seekDrink(table, mid, this.last.water) : seekHerd(table, mid, this.last.herd);
    seek.next(0);
    this.say('Looking…');
    const until = performance.now() + GIVE_UP_MS, budget = new Budget(() => SEEK_MS);
    const step = (): void => {
      const t = between.now().ms / 1000;
      // (A new ground or world makes a new timetable: the search of the old one is over.)
      if (this.walk.walk(t) !== table || performance.now() > until) return this.say(NOT_FOUND[wish]);
      while (budget.open()) {
        const r = budget.charge(() => seek.next(t));
        if (r.done) return this.show(wish, r.value);
        if (r.value) break;
      }
      this.task = schedule.after(STEP_MS, step);
    };
    step();
  }

  /** Fly to what `wish` found, or say there is none. */
  private show(wish: Wish, found: Hunt | Seen | null): void {
    // (Where the only one is the one shown last, the next press shows it again.)
    if (!found) { this.last = { ...this.last, [wish]: wish === 'hunt' ? '' : -1 }; return this.say(NOT_FOUND[wish]); }
    this.say('');
    if ('hunter' in found) {
      this.last.hunt = found.id;
      const length = Math.min(found.hunterM, found.preyM), apart = Math.hypot(found.prey[0] - found.hunter[0], found.prey[1] - found.hunter[1]);
      this.look([found.hunter, found.prey], Math.max(HUNT_ROOM * apart, HERD_LENGTHS_SHOWN * length), DOING_PX / length);
    } else {
      this.last[wish as 'water' | 'herd'] = found.id;
      const least = (wish === 'water' ? DOING_PX : SEEN_FROM_CSS_PX) / found.lengthM;
      this.look([found.at], Math.max(found.wideM, HERD_LENGTHS_SHOWN * found.lengthM), least);
    }
  }
}
