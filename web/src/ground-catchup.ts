// What changes in a place of the ground without a season turning: an edit's frame, a flood's course laid, what a burn's front or a flood swept, the ground an
// edit moved. Each tells the squares it changed (map.ts `swept`); the map asks for them (`tick`) no oftener than every `CATCHUP_MS`, nor oftener than
// twice the time the card takes to draw a screenful of plates, and begins a version of those places (map-clock.ts `refresh`): a short list of boxes of squares (plate-grid.ts
// `addBox`), so two places far apart do not redraw what lies between. The plates over them are behind it and are drawn again, aside, and swapped in whole; the rest are untouched.
// Where the cells' rows changed (`rows`), the version also reads those squares' numbers as the world has them now (the rest as the version shown has them).
import { type Squares, addBox } from './plate-grid';
import { BOX_FADE_MS } from './map-version';

/** The least time between two versions of places, ms (at most four a second). */
const CATCHUP_MS = 250;
/** How many screenfuls of plates the card draws between two, at least. */
const CATCHUP_SCREENS = 2;

/** What a version of places is of: its boxes, the squares whose rows it reads anew (none: the version shown's tables) and how long it fades in, ms. */
export interface Places { boxes: Squares[]; rows: Uint32Array; fadeMs: number }

export class Catchup {
  private boxes: Squares[] = [];
  private readonly rows = new Set<number>();
  private fadeMs = BOX_FADE_MS;
  private at = -Infinity;

  /** The squares of `box` changed; those of them `rows` names have new rows in the cells' table. It fades in over `fadeMs`, the longest asked for of those waiting. */
  swept(box: Squares, rows: ArrayLike<number> = [], fadeMs = BOX_FADE_MS): void {
    this.boxes = addBox(this.boxes, box);
    for (let i = 0; i < rows.length; i++) this.rows.add(rows[i]);
    this.fadeMs = Math.max(this.fadeMs, fadeMs);
  }

  /** What to draw now (`nowMs`: performance.now) where something waits and the last version of places is long enough ago for a card that draws a screenful of plates in `screenMs`; it is then given up. */
  tick(nowMs: number, screenMs: number): Places | null {
    if (!this.boxes.length || this.wait(nowMs, screenMs) > 0) return null;
    const places = { boxes: this.boxes, rows: Uint32Array.from(this.rows).sort(), fadeMs: this.fadeMs };
    this.clear();
    this.at = nowMs;
    return places;
  }

  /** How long till what waits is drawn, ms (Infinity: nothing waits). */
  wait(nowMs: number, screenMs: number): number {
    return this.boxes.length ? Math.max(this.at + Math.max(CATCHUP_MS, CATCHUP_SCREENS * screenMs) - nowMs, 0) : Infinity;
  }

  /** Whether rows of the cells' table wait to be read anew: the picture is not the world's till they are. */
  owesRows(): boolean { return this.rows.size > 0; }

  /** What waits is drawn by a version of the whole map: nothing is left. */
  clear(): void { this.boxes = []; this.rows.clear(); this.fadeMs = BOX_FADE_MS; }
}
