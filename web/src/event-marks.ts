// What an event of god mode draws over the map with the 2D canvas (events.ts `draw`), whether or not god mode is open: the
// trail of each planting till the core settled it, and the water of a lake being dug.
import type { Projection } from './map-surface';
import { drawFill, drawTrail } from './god-draw';
import type { GodPage } from './god-types';

/** A lake's water is drawn in its ring at most this long after the event settled, ms, where the world's samples do not
 * change (a lake the core did not dig). */
const FILL_MOST_MS = 4000;

/** The trail of a stroke of a tool that trails (`GodTool.trails`): each paint's place (squares) and radius (m), and its ink. */
export interface Trail { at: [number, number][]; radius: number[]; ink: string }

/** The lake being dug: where (squares), its radius (m), its tool's ink, when its stroke began (ms), the version of the
 * world's samples then, and when the core answered its settling (ms; 0: not yet). Its water is drawn in its ring till the
 * ground in view shows the samples it built (`GodPage.ground`). */
export interface Lake { at: [number, number]; radius: number; ink: string; began: number; from: number; settled: number }

export class EventMarks {
  trails: Trail[] = [];
  lake: Lake | null = null;

  clear(): void { this.trails = []; this.lake = null; }

  /** Over the map with its corner at (ox, oy) css px, a square `s` css px, at `now` (ms). */
  draw(ctx: CanvasRenderingContext2D, ox: number, oy: number, s: number, now: number, page: GodPage, mesh: Projection | null): void {
    for (const t of this.trails) drawTrail(ctx, t.at.map(([x, y]) => [ox + x * s, oy + y * s]), t.radius.map(r => (r / page.squareM()) * s), t.ink, mesh);
    const lake = this.lake;
    if (!lake) return;
    const [version, shown] = page.ground();
    if (lake.settled && ((version !== lake.from && shown === version) || now - lake.settled > FILL_MOST_MS)) { this.lake = null; page.redraw(); return; }
    drawFill(ctx, ox + lake.at[0] * s, oy + lake.at[1] * s, (lake.radius / page.squareM()) * s, lake.ink, now - lake.began, mesh);
    page.redraw();
  }
}
