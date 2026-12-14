// What god mode draws over the map with the 2D canvas (god.ts `draw`): the brush at its true size with the reason over it
// where its tool cannot act, the trail of a planting, the water of a lake being dug, and the fire of the heat the brush holds
// (which the GPU draws, brush-fire.ts: here its place and progress are found).
import type { BrushFireSpec } from './brush-fire';
import { drawBrush, drawFill, drawReason, drawSight, drawSizeTag, drawTrail, drawWide } from './god-draw';
import { radiusText } from './god-controls';
import { blowOf, rimOnly, type GodPage, type GodTool } from './god-types';
import type { Stroke } from './god-paint';

/** The ink of the brush where the tool cannot act: a dull red. */
const NO_INK = 'rgba(196,76,60,.95)';
/** The fire of a burn that ended is drawn at least this long after the core answered its end, ms, and on while the
 * map's own burn plays (front.ts, `GodPage.burning`): the map's flames are as long as the core's (a metre or two), a
 * speck unless the map is near, so the brush's fire shows where the ground lit while it burns. */
const FIRE_LINGERS_MS = 1500;
/** A lake's water is drawn in its ring at most this long after the stroke settled, ms, where the world's samples do not
 * change (a lake the core did not dig). */
const FILL_MOST_MS = 4000;

/** The lake being dug: where (squares), its radius (m), its tool's ink, when its stroke began (ms), the version of the
 * world's samples then, and when the core answered its settling (ms; 0: not yet). Its water is drawn in its ring till the
 * ground in view shows the samples it built (`GodPage.ground`). */
export interface Lake { at: [number, number]; radius: number; ink: string; began: number; from: number; settled: number }

/** The brush's radii, m (its sizes), the one it starts at, and how long its size shows on the map after one is picked, ms. */
export const RADII_M = [150, 300, 600, 1000, 2000, 3000], FIRST_RADIUS = 2, SIZE_SHOWN_MS = 1500;
/** The radii a tool that takes no brush smaller than `least` m may have. */
export const radiiFor = (least = 0): number[] => RADII_M.filter(m => m >= least);

/** What the brush is as `GodView.brush` draws it: its tool, place (squares) and radius (m), the sight (`GodPage.aim`;
 * null: the brush is under the pointer), why the tool cannot act there ('': it can), the stroke under way and the one
 * whose heat shows (the last of those), and where the map's corner is (`ox`, `oy`) and how many pixels a square takes. */
export interface BrushLook {
  tool: GodTool; at: [number, number]; aim: [number, number] | null; why: string; radius: number;
  stroke: Stroke | null; burning: Stroke | null; now: number; ox: number; oy: number; s: number;
}

export class GodView {
  /** The lake being dug, drawn in its ring till the ground in view shows what it built (null: none). */
  lake: Lake | null = null;
  /** The map's corner and the pixels a square takes, as last drawn. */
  drawnAt: [number, number, number] | null = null;
  /** The part of the map in view as last drawn, squares (west, north, east, south). */
  viewed: [number, number, number, number] | null = null;
  /** When the size of the brush picked last stops showing on the map (ms). */
  sizeShownTill = 0;
  /** The fire of the last burn, drawn where it struck (squares) till the map's own has begun (`till`, ms). */
  private lingers: { at: [number, number]; progress: number; till: number; lit: number } = { at: [0, 0], progress: 0, till: 0, lit: 0 };

  /** A burn that settled: its fire stays in the brush till the map's own has begun. */
  lingered(st: Stroke): void { this.lingers = { at: st.now, progress: st.progress, till: performance.now() + FIRE_LINGERS_MS, lit: st.lit }; }

  /** The trail of a planting: each paint's place and radius, in its ink. */
  trail(ctx: CanvasRenderingContext2D, ox: number, oy: number, s: number, trail: { at: [number, number][]; radius: number[]; ink: string }, squareM: number): void {
    drawTrail(ctx, trail.at.map(([x, y]) => [ox + x * s, oy + y * s]), trail.radius.map(r => (r / squareM) * s), trail.ink);
  }

  /** The water of the lake being dug (`lake`), in its ring, till the core settled it and the ground in view shows
   * the samples it built, or `FILL_MOST_MS` after it settled where they did not change. */
  filling(ctx: CanvasRenderingContext2D, ox: number, oy: number, s: number, now: number, page: GodPage): void {
    const lake = this.lake;
    if (!lake) return;
    const [version, shown] = page.ground();
    if (lake.settled && ((version !== lake.from && shown === version) || now - lake.settled > FILL_MOST_MS)) { this.lake = null; page.redraw(); return; }
    drawFill(ctx, ox + lake.at[0] * s, oy + lake.at[1] * s, (lake.radius / page.squareM()) * s, lake.ink, now - lake.began);
    page.redraw();
  }

  /** The brush at its true size at the sight or under the cursor, with its size just after one was picked (and always
   * while it is wider than the view, with a frame at the view's edge) and the reason over it where the tool cannot act
   * there. Returns the fire of the heat it holds (and of a burn that ended till the map's own fire has begun to spread
   * from it), for the GPU: it flickers, so the map's overlay is drawn again at the next frame while it burns. */
  brush(ctx: CanvasRenderingContext2D, b: BrushLook, page: GodPage): BrushFireSpec | null {
    const { tool, now, why } = b, ink = why ? NO_INK : tool.ink;
    // (A blow has no brush: only the shadow of what will strike lies on the map, which the effects draw; a phone's sight stays.)
    if (blowOf(tool)) { if (b.aim) drawSight(ctx, b.ox + b.at[0] * b.s, b.oy + b.at[1] * b.s); return null; }
    const [cx, cy] = [b.ox + b.at[0] * b.s, b.oy + b.at[1] * b.s];
    const r = (b.radius / page.squareM()) * b.s;
    drawBrush(ctx, cx, cy, r, ink, b.stroke !== null, rimOnly(tool), b.stroke?.progress ?? -1);
    if (this.lingers.till > 0 && now >= this.lingers.till && !page.burning()) this.lingers.till = 0;
    const burnt = b.burning, linger = this.lingers.till > 0 ? this.lingers : null;
    const fire = burnt && !why ? { at: burnt.now, progress: burnt.progress, lit: burnt.lit } : linger;
    let spec: BrushFireSpec | null = null;
    if (fire && fire.progress > 0) {
      const m = page.squareM();
      spec = { at: [fire.at[0] * m, fire.at[1] * m], radiusM: b.radius, progress: fire.progress, burstMs: fire.lit > 0 ? now - fire.lit : -1 };
      page.redraw();
    }
    if (b.aim) drawSight(ctx, cx, cy);
    // (A brush whose rim lies wholly out of the view says so, and its size, in place of the size picked.)
    const W = ctx.canvas.clientWidth, H = ctx.canvas.clientHeight;
    if (r > Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy))) drawWide(ctx, cx, cy, ink, radiusText(b.radius));
    else if (now < this.sizeShownTill) drawSizeTag(ctx, cx, cy, r, radiusText(b.radius));
    if (why) drawReason(ctx, cx, cy, r, why);
    return spec;
  }
}
