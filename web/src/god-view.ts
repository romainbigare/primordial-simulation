// What god mode draws over the map with the 2D canvas (god.ts `draw`): the brush at its true size with the reason over it
// where its tool cannot act, and the aim of a wave and of a throw. And the place and progress of the fire of the heat the brush holds, which the map's layer
// draws (air-fire.ts).
import type { BrushFireSpec } from './air-fire';
import { drawArrow, drawArrowTag, drawBrush, drawLine, drawReason, drawRing, drawSight, drawSizeTag, drawWide } from './god-draw';
import type { WaveAim } from './god-wave';
import { ASHORE_RADII, FULL_SHARE } from './layout';
import { radiusText } from './god-controls';
import { blowOf, rimOnly, type GodPage, type GodTool } from './god-types';
import type { Stroke } from './god-paint';

/** The ink of the brush where the tool cannot act: a dull red. */
const NO_INK = 'rgba(196,76,60,.95)';
/** The fire of a burn that ended is drawn at least this long after the core answered its end, ms, and on while the
 * map's own burn plays (front.ts, `GodPage.burning`): the map's flames are as long as the core's (a metre or two), a
 * speck unless the map is near, so the brush's fire shows where the ground lit while it burns. */
const FIRE_LINGERS_MS = 1500;
/** The brush's radii, m (its sizes), the one it starts at, and how long its size shows on the map after one is picked, ms. */
export const RADII_M = [150, 300, 600, 1000, 2000, 3000], FIRST_RADIUS = 2, SIZE_SHOWN_MS = 1500;
/** The ring about an aiming finger is this far across, css px. */
const FINGER_RING_PX = 56;
/** A wave's arrow is this long, css px, and stands off the brush's middle by the brush's radius, at most `ARROW_OFF_PX`. */
const ARROW_PX = 34, ARROW_OFF_PX = 90;
/** A throw's arrow is as long as the strip the finger sweeps, within these, css px. */
const THROW_ARROW_PX = [32, 140] as const;
/** A distance `m` (m) in words, roughly. */
const roughly = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`);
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
  /** The map's corner and the pixels a square takes, as last drawn. */
  drawnAt: [number, number, number] | null = null;
  /** When the size of the brush picked last stops showing on the map (ms). */
  sizeShownTill = 0;
  /** The fire of the last burn, drawn where it struck (squares) till the map's own has begun (`till`, ms). */
  private lingers: { at: [number, number]; progress: number; till: number; lit: number } = { at: [0, 0], progress: 0, till: 0, lit: 0 };

  /** A ring about a finger that aims tool `tool` at `at` (squares), so the aim shows round the finger: never less than
   * `FINGER_RING_PX` across. */
  ring(ctx: CanvasRenderingContext2D, at: [number, number], tool: GodTool, ox: number, oy: number, s: number): void { drawRing(ctx, ox + at[0] * s, oy + at[1] * s, FINGER_RING_PX / 2, tool.ink); }

  /** The aim of a wave of the brush of radius `radius` m at `at` (squares) that the core says comes ashore as `shore`:
   * an arrow by the brush the way the wave will travel with about how far inland it may run, and on the map the shore
   * it breaks on (where it stands at its full height) and, dashed, the line through where the core says it may run to. */
  wave(ctx: CanvasRenderingContext2D, at: [number, number], shore: WaveAim, radius: number, ink: string, ox: number, oy: number, s: number, squareM: number): void {
    const [sx, sy] = shore.seaward, pxM = s / squareM, off = Math.min(radius * pxM, ARROW_OFF_PX);
    const by = (d: number): [number, number] => [ox + at[0] * s + sx * d, oy + at[1] * s + sy * d];
    const half = radius * ASHORE_RADII * FULL_SHARE * pxM;
    drawLine(ctx, [-half, half].map((a): [number, number] => [ox + shore.at[0] * s - sy * a, oy + shore.at[1] * s + sx * a]), ink);
    drawLine(ctx, shore.inland.map(([x, y]): [number, number] => [ox + x * s, oy + y * s]), ink, true);
    const tail = by(off + 6 + ARROW_PX), head = by(off + 6);
    drawArrow(ctx, tail, head, ink);
    drawArrowTag(ctx, tail, head, `about ${roughly(shore.inlandM)} inland`);
  }

  /** The side a throw goes to: an arrow from the fingertip at `at` (squares) along `way` (a unit vector, east and south),
   * as long as the strip of `trackM` m it sweeps. */
  throwing(ctx: CanvasRenderingContext2D, at: [number, number], way: [number, number], trackM: number, ink: string, ox: number, oy: number, s: number, squareM: number): void {
    const px = Math.min(Math.max((trackM / squareM) * s, THROW_ARROW_PX[0]), THROW_ARROW_PX[1]);
    const from: [number, number] = [ox + at[0] * s, oy + at[1] * s];
    drawArrow(ctx, from, [from[0] + way[0] * px, from[1] + way[1] * px], ink);
  }

  /** A burn that settled: its fire stays in the brush till the map's own has begun. */
  lingered(st: Stroke): void { this.lingers = { at: st.now, progress: st.progress, till: performance.now() + FIRE_LINGERS_MS, lit: st.lit }; }

  /** The fire of the heat the stroke `burnt` holds, where the tool can act (`why` ''), else of a burn that ended, till the
   * map's own fire has begun to spread from it (null: none), in the brush of radius `radius` m at `now` (ms). */
  fire(burnt: Stroke | null, why: string, radius: number, now: number, page: GodPage): BrushFireSpec | null {
    if (this.lingers.till > 0 && now >= this.lingers.till && !page.burning()) this.lingers.till = 0;
    const linger = this.lingers.till > 0 ? this.lingers : null;
    const fire = burnt && !why ? { at: burnt.now, progress: burnt.progress, lit: burnt.lit } : linger;
    if (!fire || !(fire.progress > 0)) return null;
    const m = page.squareM();
    return { at: [fire.at[0] * m, fire.at[1] * m], radiusM: radius, progress: fire.progress, burstMs: fire.lit > 0 ? now - fire.lit : -1 };
  }

  /** The brush at its true size at the sight or under the cursor, with its size just after one was picked (and always
   * while it is wider than the view, with a frame at the view's edge) and the reason over it where the tool cannot act
   * there. */
  brush(ctx: CanvasRenderingContext2D, b: BrushLook, page: GodPage): void {
    const { tool, now, why } = b, ink = why ? NO_INK : tool.ink;
    // (A blow has no brush: only the shadow of what will strike lies on the map, which the effects draw; a phone's sight stays.)
    if (blowOf(tool)) { if (b.aim) drawSight(ctx, b.ox + b.at[0] * b.s, b.oy + b.at[1] * b.s); return; }
    const [cx, cy] = [b.ox + b.at[0] * b.s, b.oy + b.at[1] * b.s];
    const r = (b.radius / page.squareM()) * b.s;
    drawBrush(ctx, cx, cy, r, ink, b.stroke !== null, rimOnly(tool), b.stroke?.progress ?? -1);
    if (b.aim) drawSight(ctx, cx, cy);
    // (A brush whose rim lies wholly out of the view says so, and its size, in place of the size picked.)
    const W = ctx.canvas.clientWidth, H = ctx.canvas.clientHeight;
    if (r > Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy))) drawWide(ctx, cx, cy, ink, radiusText(b.radius));
    else if (now < this.sizeShownTill) drawSizeTag(ctx, cx, cy, r, radiusText(b.radius));
    if (why) drawReason(ctx, cx, cy, r, why);
  }
}
