// The Fire look's one entry point (handover.md 11.3), for every tool whose edit burns (Fire, Meteor): `FireFront.burnt`
// with the core's answer. The fire of a stroke is played on the map though the world stands still: the core says
// which squares lie in the cells its flames reached (god-types.ts `Settled`); the frame that follows says which of them
// burnt now. A frame is shown in steps (page-view.ts `publish`), so a burn waits for the first frame shown that is newer
// than its answer, and plays with it: it grows from its strike over those squares, each to the share of its land the core
// says burnt (fire.ts `play`, burns.ts); the flames, embers, smoke, char, ash and dead trunks follow from the world's own
// state.
import { World, decode } from './data';
import type { Fire } from './fire';

/** A square burnt now: its months since it last burnt are fewer than this. */
const NOW_MONTHS = 1;

/** A burn told of: the squares in the cells a stroke's flames reached, where it struck (squares), where its heat lit the
 * ground (m), how far about those places the ground is hot (m), and the frame the page held then, which does not tell of it. */
interface Told { squares: number[]; strike: [number, number]; lit: [number, number][]; hot: number; before: Uint8Array | undefined }

export class FireFront {
  /** The burns told of whose frame is not shown yet, oldest first. */
  private waiting: Told[] = [];

  /** `held`: the world the page holds, its data the latest frame that came. */
  constructor(private fire: Fire, private held: () => World | null) {}

  /** The entry point. The squares a stroke burnt (`Settled.burnt`'s cells as squares) from its strike at `strike`
   * (squares), its heat having lit the ground at `lit` (m; none: at the strike): played once the frame after it is shown.
   * `hot` m about those places the ground itself is hot (an impact's floor, heat in the ground rather than in plants):
   * it glows as embers, dull red to yellow-white, and cools to a dark crust over about a day (burns.ts `heat`), whether
   * or not anything burnt there (0: none). */
  burnt(squares: number[], strike: [number, number], lit: [number, number][], hot = 0): void {
    this.waiting.push({ squares, strike, lit, hot, before: this.held()?.data });
    this.fire.hold();
  }

  /** The frame of world `w` is shown, its fire set (fire.ts `set`): the burns it tells of play. */
  shown(w: World): void {
    const now = this.waiting.filter(b => b.before !== w.data);
    if (!now.length) return;
    this.waiting = this.waiting.filter(b => b.before === w.data);
    // (No fire told: the planes are let go as they are.)
    if (!w.index.has('burnt_age')) this.fire.still();
    else {
      const age = decode(w, 0, 'burnt_age');
      for (const burn of now) {
        const reached = new Uint8Array(age.length);
        for (const i of burn.squares) if (age[i] < NOW_MONTHS) reached[i] = 1;
        this.fire.play(reached, burn.strike, burn.lit, burn.hot);
      }
    }
    if (this.waiting.length) this.fire.hold();
  }

  /** The stroke was undone: no burn waits, and every one has burnt out. */
  undone(): void { this.waiting = []; this.fire.undone(); }
}
