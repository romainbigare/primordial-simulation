// The Fire look's one entry point (handover.md 11.3), for every tool whose edit burns (Fire, Meteor): `FireFront.burnt`
// with the core's answer. The fire of a stroke is played on the map though the world stands still: the core says
// which squares lie in the cells its flames reached (god-types.ts `Settled`); the frame that follows says which of them
// burnt now, and the burn grows from its strike over them, each to the share of its land the core says burnt (fire.ts
// `play`, burns.ts); the flames, embers, smoke, char, ash and dead trunks follow from the world's own state.
import { World, decode } from './data';
import type { Fire } from './fire';

/** A square burnt now: its months since it last burnt are fewer than this. */
const NOW_MONTHS = 1;

export class FireFront {
  /** The squares in the cells a stroke's flames reached, where it struck (squares) and where its heat lit the ground
   * (m), till the frame after the stroke comes. */
  private waiting: { squares: number[]; strike: [number, number]; lit: [number, number][]; hot: number } | null = null;

  constructor(private fire: Fire) {}

  /** The entry point. The squares a stroke burnt (`Settled.burnt`'s cells as squares) from its strike at `strike`
   * (squares), its heat having lit the ground at `lit` (m; none: at the strike): played once the frame after it comes.
   * `hot` m about those places the ground itself is hot (an impact's floor, heat in the ground rather than in plants):
   * it glows as embers, dull red to yellow-white, and cools to a dark crust over about a day (burns.ts `heat`), whether
   * or not anything burnt there (0: none). */
  burnt(squares: number[], strike: [number, number], lit: [number, number][], hot = 0): void {
    this.waiting = { squares, strike, lit, hot };
    this.fire.hold();
  }

  /** A frame of world `w`: where a burn waits, the squares it burnt now play. */
  frame(w: World): void {
    const burn = this.waiting;
    this.waiting = null;
    if (!burn) return;
    // (No fire told: the planes are let go as they are.)
    if (!w.index.has('burnt_age')) return this.fire.still();
    const age = decode(w, 0, 'burnt_age'), reached = new Uint8Array(age.length);
    for (const i of burn.squares) if (age[i] < NOW_MONTHS) reached[i] = 1;
    this.fire.play(reached, burn.strike, burn.lit, burn.hot);
  }
}
