// The flames and smoke of the fires burning in view (web/shaders/flames.wgsl), a layer of the live layer (live-pass.ts):
// drawn over the slow picture at every frame from the page's own clock, so the flames flicker in real time and the front
// that burns between two frames of the world creeps with the clock's share (`between.live`), never faded between pictures.
// The trees of the picture hide what stands behind them (lib/trees_read.wgsl). The layer keeps no timer: the map asks
// `moving` when it sets the live layer's beat (map.ts `ticks`).
import { between } from './between';
import { Draw, Pass, notMade } from './gpu';
import { frameOf } from './field-window';
import type { Box, Fire } from './fire';
import type { Land } from './land';
import type { LiveFrame, LiveLayer } from './live-pass';

/** Frames a second while a fire in view burns. */
export const FIRE_FPS = 8;

/** A rectangle of the target, px: x0, y0, x1, y1. */
type Rect = [number, number, number, number];

/** The rectangle of the target box `b` of squares covers, where the map's corner is at (`left`, `top`) px and a square
 * takes `side` px, out to whole pixels. */
function boxRect(b: Box, left: number, top: number, side: number): Rect {
  return [Math.floor(left + b[0] * side), Math.floor(top + b[1] * side), Math.ceil(left + b[2] * side), Math.ceil(top + b[3] * side)];
}

export class Flames implements LiveLayer {
  /** The live map, whose ground the flames stand on (none: no flames drawn). */
  land: Land | null = null;
  /** The draw `prepare` decided: the rectangle of the target and the bindings (none: nothing is drawn). */
  private drawn: { rect: number[]; binds: Draw['binds'] } | null = null;
  /** Whether a fire burns in the view (also while its program is not made yet). */
  private burning = false;

  constructor(private fire: Fire) {}

  prepare(f: LiveFrame): void {
    const { gpu, ox, oy, s, d, w: W, h: H, map } = f, box = this.fire.flames;
    this.drawn = null;
    this.burning = box !== null && !f.layerView && box[2] > -ox / s && box[0] < (W - ox) / s && box[3] > -oy / s && box[1] < (H - oy) / s;
    this.fire.prepare(gpu, f.waiting);
    if (!this.burning || !box || !this.land) return;
    const ground = this.land.lawBinds(gpu, this.land.screen, between.now());
    if (!ground) return;
    // (The target is the screen: a pixel of it is the screen's.)
    const missing = notMade(gpu, ['flames']), mpp = map.cellM / (s * d);
    f.waiting.push(...missing);
    if (missing.length) return;
    const moment = between.live();
    const left = Math.round(ox * d), top = oy * d, side = s * d;
    // The map's part of the target, and of it the part the fires reach.
    const [x0, y0] = [Math.max(left, 0), Math.max(top, 0)], [x1, y1] = [Math.min(left + map.w * side, W * d), Math.min(top + map.h * side, H * d)];
    const r = boxRect(box, left, top, side), rect = [Math.max(r[0], x0), Math.max(r[1], y0), Math.min(r[2], x1), Math.min(r[3], y1)];
    const binds = this.fire.binds(gpu, frameOf(left, top, mpp, mpp), moment.ms, moment.share);
    if (rect[2] <= rect[0] || rect[3] <= rect[1] || !binds) return;
    this.drawn = { rect: [rect[0], rect[1], rect[2] - rect[0], rect[3] - rect[1]], binds: { ...ground, ...binds, ...f.depth } };
  }

  /** Draw the flames in `p`, as `prepare` decided. */
  draw(p: Pass): void {
    if (this.drawn) p.draw('flames', { rect: this.drawn.rect, binds: this.drawn.binds }, true);
  }

  /** The period, ms, at which the flames flicker while a fire burns in view. */
  moving(): number | null { return this.burning ? 1000 / FIRE_FPS : null; }
}
