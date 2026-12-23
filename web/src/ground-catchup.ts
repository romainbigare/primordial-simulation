// What changes in a place of the ground without a season turning: an edit's frame, a flood's course laid, what a burn's front or a flood swept, the ground an edit moved. Each tells the squares it changed, and all
// that waits to be drawn is held here. What an edit changed (the core's list, wasm/src/edit/touched.rs) waits first for the frame's tables to be published (`note`, `publish`): a version begun before would read
// the old ones. The map asks for what waits (`tick`) no oftener than every `CATCHUP_MS`, nor oftener than twice the time the card takes to draw a screenful of plates, and begins a version of those places
// (map-clock.ts `beginVersion`): a short list of boxes of squares (plate-grid.ts `addBox`), so two places far apart do not redraw what lies between. The plates over them are behind it and are drawn again,
// aside, and swapped in whole; the rest are untouched. Where the cells' rows changed (`rows`), the version reads those squares' numbers as the latest published has them, the rest as the version shown has them.
import { BLEND_SQUARES, type Squares, addBox } from './plate-grid';
import { BOX_FADE_MS } from './map-version';

/** The least time between two versions of places, ms (at most four a second). */
const CATCHUP_MS = 250;
/** How many screenfuls of plates the card draws between two, at least. */
const CATCHUP_SCREENS = 2;

/** What a version of places is of: its boxes, the squares whose rows it reads anew (none: the version shown's tables) and how long it fades in, ms. */
export interface Places { boxes: Squares[]; rows: Uint32Array; fadeMs: number }

/** What waits: boxes of squares, the squares of them whose rows are new, and the longest fade asked for. */
class Waiting {
  boxes: Squares[] = [];
  readonly rows = new Set<number>();
  fadeMs = BOX_FADE_MS;

  add(box: Squares, rows: Iterable<number>, fadeMs: number): void {
    this.boxes = addBox(this.boxes, box);
    for (const r of rows) this.rows.add(r);
    this.fadeMs = Math.max(this.fadeMs, fadeMs);
  }
}

export class Catchup {
  private waiting = new Waiting();
  /** What a version of the whole map took over, till the next takes it (it comes back where that version is let go unshown). */
  private held = new Waiting();
  /** The squares an edit changed whose numbers are not published yet, and the fade they ask for. */
  private readonly noted = new Set<number>();
  private notedMs = BOX_FADE_MS;
  private at = -Infinity;

  /** The squares of `box` changed; those of them `rows` names have new rows in the cells' table. It fades in over `fadeMs`, the longest asked for of those waiting. */
  swept(box: Squares, rows: Iterable<number> = [], fadeMs = BOX_FADE_MS): void { this.waiting.add(box, rows, fadeMs); }

  /** An edit's frame changed the squares `squares`; they fade in over `fadeMs`. They wait for the publish of its tables. */
  note(squares: ArrayLike<number>, fadeMs = BOX_FADE_MS): void {
    for (let i = 0; i < squares.length; i++) this.noted.add(squares[i]);
    this.notedMs = Math.max(this.notedMs, fadeMs);
  }

  /** The tables of the latest frame are published over a map `w` x `h` squares: each square noted waits to be drawn, with the squares a number is blended into. Without the cover (`covered` false: fire plays and the cover
   * stands as it was) they stay noted, and wait again at the publish that has it. */
  publish(w: number, h: number, covered: boolean): void {
    for (const s of this.noted) {
      const x = s % w, y = Math.floor(s / w);
      this.swept([Math.max(x - BLEND_SQUARES, 0), Math.max(y - BLEND_SQUARES, 0), Math.min(x + 1 + BLEND_SQUARES, w), Math.min(y + 1 + BLEND_SQUARES, h)], [s], this.notedMs);
    }
    if (covered) { this.noted.clear(); this.notedMs = BOX_FADE_MS; }
  }

  /** What to draw now (`nowMs`: performance.now) where something waits and the last version of places is long enough ago for a card that draws a screenful of plates in `screenMs`; it is then given up. */
  tick(nowMs: number, screenMs: number): Places | null {
    const { boxes, rows, fadeMs } = this.waiting;
    if (!boxes.length || this.wait(nowMs, screenMs) > 0) return null;
    this.waiting = new Waiting();
    this.at = nowMs;
    return { boxes, rows: Uint32Array.from(rows).sort(), fadeMs };
  }

  /** How long till what waits is drawn, ms (Infinity: nothing waits). */
  wait(nowMs: number, screenMs: number): number {
    return this.waiting.boxes.length ? Math.max(this.at + Math.max(CATCHUP_MS, CATCHUP_SCREENS * screenMs) - nowMs, 0) : Infinity;
  }

  /** Whether rows of the cells' table wait to be drawn: the picture is not the world's till they are. */
  owesRows(): boolean { return this.noted.size > 0 || this.waiting.rows.size > 0; }

  /** A version of the whole map begins, which draws every plate from the latest published: it takes over what waits. */
  whole(): void { this.held = this.waiting; this.waiting = new Waiting(); }

  /** The version of the whole map was let go unshown: what it took over waits again. */
  giveBack(): void {
    for (const box of this.held.boxes) this.swept(box, this.held.rows, this.held.fadeMs);
    this.held = new Waiting();
  }

  /** Another world: nothing waits. */
  reset(): void { this.waiting = new Waiting(); this.held = new Waiting(); this.noted.clear(); this.notedMs = BOX_FADE_MS; }
}
