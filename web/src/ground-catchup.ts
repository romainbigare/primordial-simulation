// What changes in a place of the ground without a season turning. Each change tells the squares it changed, and all that waits to be drawn is held here, in two lots. What the player's HAND did (an edit's frame, by the core's list,
// wasm/src/edit/touched.rs; the ground its stroke moved, by `preview`; a blow's mark, blow-book.ts) is drawn at once. What EVENTS of the world swept (a burn's front, a flood and its course laid, a mark that wore away) waits, after the last such version was shown, as long as that one took to come, and at least `CATCHUP_MS`: events' plates take at most half of the time. What an edit changed waits first for the frame's tables to be published (`note`, `publish`): a version begun before would read the old ones. The map takes a lot as a version of those places
// (map-clock.ts `beginVersion`): a short list of boxes of squares (plate-grid.ts `addBox`), so two places far apart do not redraw what lies between. Where the cells' rows changed (`rows`), the version reads those squares' numbers
// as the latest published has them, the rest as the version shown has them.
import { type Squares, addBox, blendedBox } from './plate-grid';
import { BOX_FADE_MS } from './map-version';

/** The least time from one version of what events swept being shown to the next, ms. */
const CATCHUP_MS = 250;

/** What a version of places is of: its boxes, the squares whose rows it reads anew (none: the version shown's tables) and how long it fades in, ms. */
export interface Places { boxes: Squares[]; rows: Uint32Array; fadeMs: number }

/** A lot that waits: boxes of squares, the squares of them whose rows are new, and the longest fade asked for. */
class Waiting {
  boxes: Squares[] = [];
  readonly rows = new Set<number>();
  fadeMs = 0;

  add(box: Squares, rows: Iterable<number>, fadeMs: number): void {
    this.boxes = addBox(this.boxes, box);
    for (const r of rows) this.rows.add(r);
    this.fadeMs = Math.max(this.fadeMs, fadeMs);
  }

  merge(other: Waiting): void { for (const box of other.boxes) this.add(box, other.rows, other.fadeMs); }

  /** It as a version takes it (null: nothing waits). */
  places(): Places | null { return this.boxes.length ? { boxes: this.boxes, rows: Uint32Array.from(this.rows).sort(), fadeMs: this.fadeMs } : null; }
}

/** The squares an edit changed whose numbers are not published yet, and the fade they ask for. */
class Noted {
  readonly squares = new Set<number>();
  fadeMs = BOX_FADE_MS;
  clear(): void { this.squares.clear(); this.fadeMs = BOX_FADE_MS; }
}

/** The two lots. */
interface Lots { hand: Waiting; events: Waiting }
const empty = (): Lots => ({ hand: new Waiting(), events: new Waiting() });

export class Catchup {
  private lots = empty();
  /** What the version pending took, till the next takes: it comes back where that version is let go unshown. */
  private held = empty();
  /** What waits for its numbers, for each lot. */
  private readonly noted = { hand: new Noted(), events: new Noted() };
  /** When the version of the events' lot on the way began (NaN: none is), and when the lot may be taken again. */
  private begun = NaN;
  private next = -Infinity;

  /** An event of the world changed the squares of `box`; those of them `rows` names have new rows in the cells' table. It fades in over `fadeMs`, the longest asked for of those waiting. */
  swept(box: Squares, rows: Iterable<number> = [], fadeMs = BOX_FADE_MS): void { this.lots.events.add(box, rows, fadeMs); }

  /** The player's stroke moved the ground of the squares of `box`. */
  moved(box: Squares): void { this.lots.hand.add(box, [], BOX_FADE_MS); }

  /** The marks of the squares of `box` changed, by the player's hand (`hand`) or the world's wear: with no fade (the blow's own picture covers the change). */
  marked(box: Squares, hand: boolean): void { this.lots[hand ? 'hand' : 'events'].add(box, [], 0); }

  /** An edit's frame changed the squares `squares`, by the player's hand (`hand`) or a flood's course; they fade in over `fadeMs`. They wait for the publish of its tables. */
  note(squares: ArrayLike<number>, hand: boolean, fadeMs = BOX_FADE_MS): void {
    const noted = this.noted[hand ? 'hand' : 'events'];
    for (let i = 0; i < squares.length; i++) noted.squares.add(squares[i]);
    noted.fadeMs = Math.max(noted.fadeMs, fadeMs);
  }

  /** The tables of the latest frame are published over a map `w` x `h` squares: each square noted waits to be drawn in its lot, with the squares a number is blended into. Without the cover (`covered` false: fire plays and the cover
   * stands as it was) they stay noted, and wait again at the publish that has it. */
  publish(w: number, h: number, covered: boolean): void {
    for (const lot of ['hand', 'events'] as const) {
      const noted = this.noted[lot];
      for (const s of noted.squares) {
        const x = s % w, y = Math.floor(s / w);
        this.lots[lot].add(blendedBox([x, y, x + 1, y + 1], w, h), [s], noted.fadeMs);
      }
      if (covered) noted.clear();
    }
  }

  /** Whether what the hand did waits to be drawn. */
  handDue(): boolean { return this.lots.hand.boxes.length > 0; }

  /** Take what the hand did (null: nothing waits). A hand's version is never let go, so nothing comes back of it. */
  takeHand(): Places | null {
    const places = this.lots.hand.places();
    this.lots.hand = new Waiting();
    this.held = empty();
    return places;
  }

  /** Take what events swept (`nowMs`: performance.now) where the wait after the last such version is over (null: not yet, or nothing). */
  tick(nowMs: number): Places | null {
    const taken = this.lots.events, places = taken.places();
    if (!places || this.eventsWait(nowMs) > 0) return null;
    this.lots.events = new Waiting();
    this.held = { hand: new Waiting(), events: taken };
    this.begun = nowMs;
    return places;
  }

  /** The version on the way is shown: where it was of the events' lot, the next waits as long as it took. */
  shown(nowMs: number): void {
    if (Number.isNaN(this.begun)) return;
    this.next = nowMs + Math.max(CATCHUP_MS, nowMs - this.begun);
    this.begun = NaN;
  }

  /** How long till the events' lot may be taken, ms (Infinity: nothing waits). */
  eventsWait(nowMs: number): number { return this.lots.events.boxes.length ? Math.max(this.next - nowMs, 0) : Infinity; }

  /** How long till something is to be drawn, ms (Infinity: nothing waits). */
  wait(nowMs: number): number { return this.handDue() ? 0 : this.eventsWait(nowMs); }

  /** Whether a change waits to be drawn: the picture is not the world's till it is. */
  owes(): boolean { return this.noted.hand.squares.size > 0 || this.noted.events.squares.size > 0 || this.lots.hand.boxes.length > 0 || this.lots.events.boxes.length > 0; }

  /** A version of the whole map begins, which draws every plate from the latest published: it takes over what waits, and `taken`, what was taken for it already. */
  whole(taken: Places | null = null): void {
    this.begun = NaN;
    this.held = this.lots;
    this.lots = empty();
    if (taken) for (const box of taken.boxes) this.held.events.add(box, taken.rows, taken.fadeMs);
  }

  /** The version pending was let go unshown: what it took waits again. */
  giveBack(): void {
    this.begun = NaN;
    this.lots.hand.merge(this.held.hand);
    this.lots.events.merge(this.held.events);
    this.held = empty();
  }

  /** Another world: nothing waits. */
  reset(): void { this.begun = NaN; this.next = -Infinity; this.lots = empty(); this.held = empty(); this.noted.hand.clear(); this.noted.events.clear(); }
}
