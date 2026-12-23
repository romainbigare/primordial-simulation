// The fires burning in view over the live map (a burn that is a scar is the ground's: burns.ts), a layer of the live layer
// (live-pass.ts): drawn over the slow picture at every frame from the page's own clock, so the flames flicker in real time
// and the front that burns between two frames of the world creeps with the clock's share (`between.now`), never faded
// between pictures. Three programs, each drawn only where its thing is: the burning and hot ground (fire_ground.wgsl),
// the flames (fire_flames.wgsl), drawn over all that is soft, and the smoke, drawn into the soft picture that lies over
// the ground and the animals (fire_smoke.wgsl, soft-target.ts). The trees of the picture hide the ground's fire and the flames that stand behind them
// (lib/trees_read.wgsl). The layer keeps no timer: it moves while a fire burns in view, and the live pass composes the
// map at its pace.
import { between } from './between';
import { Draw, Gpu, Pass, Texture, notMade } from './gpu';
import { BIND, SMOKE_NEAR_M } from './layout';
import { spend } from './cost';
import type { Box, Fire, FireBoxes } from './fire';
import type { Land } from './land';
import type { LiveFrame, LiveLayer, LiveNeed } from './live-pass';

/** A rectangle of the target, px: x0, y0, x1, y1. */
type Rect = [number, number, number, number];

/** The rectangle of the target box `b` of squares covers, where the map's corner is at (`left`, `top`) px and a square
 * takes `side` px, out to whole pixels. */
function boxRect(b: Box, left: number, top: number, side: number): Rect {
  return [Math.floor(left + b[0] * side), Math.floor(top + b[1] * side), Math.ceil(left + b[2] * side), Math.ceil(top + b[3] * side)];
}

/** The part of the target (x, y, w, h px) the box `b` of squares covers within the map's part of it (null: none). */
function partOf(b: Box | null, f: LiveFrame): number[] | null {
  if (!b) return null;
  const { ox, oy, s, d, w: W, h: H, map } = f, left = Math.round(ox * d), top = oy * d, side = s * d;
  const r = boxRect(b, left, top, side);
  const x0 = Math.max(r[0], left, 0), y0 = Math.max(r[1], top, 0), x1 = Math.min(r[2], left + map.w * side, W * d), y1 = Math.min(r[3], top + map.h * side, H * d);
  return x1 <= x0 || y1 <= y0 ? null : [x0, y0, x1 - x0, y1 - y0];
}

export class Flames implements LiveLayer {
  readonly name = 'fire';
  readonly effect = true;
  /** The live map, whose ground the flames stand on (none: no flames drawn). */
  land: Land | null = null;
  private readonly need: LiveNeed = { moves: false, nextMs: Infinity };
  /** The draws `frame` decided over the screen: their rectangles of the target, and the bindings (null: nothing). */
  private drawn: { ground: number[] | null; flames: number[] | null; binds: Draw['binds'] } | null = null;
  /** Whether a fire burns in the view (also while its program is not made yet). */
  private burning = false;

  /** `arrivals`: the bindings that say where a flood's liquid has come (flood-live.ts `arrivals`). */
  constructor(private fire: Fire, private arrivals: (gpu: Gpu) => Draw['binds']) {}

  frame(f: LiveFrame): LiveNeed {
    this.drawn = null;
    this.prepare(f);
    this.need.moves = this.burning;
    this.need.trees = this.drawn !== null;
    return this.need;
  }

  /** Decide the draws of the frame and ask the soft picture for its smoke: the parts of the target the fires reach, with the ground's, the
   * fire's and the shared bindings. */
  private prepare(f: LiveFrame): void {
    const { gpu, s, d, map } = f;
    this.burning = false;
    // Bake the world frame at its own moment even if this particular view cannot see the plume.
    this.fire.prepare(gpu, f.waiting);
    if (f.layerView || !this.land) return;
    const parts = this.parts(f, Math.fround(1 / Math.fround(s * d / map.cellM)) < Math.fround(SMOKE_NEAR_M));
    if (!parts) { spend('fire culled', 1); return; }
    this.burning = true;
    const ground = this.land.lawBinds(gpu, this.land.screen, between.ground());
    const binds = ground && this.fire.binds(gpu, f.moment, this.fire.grounded ?? f.moment.fireMs, f.budget.embers);
    if (!binds) return;
    const all = { ...ground, ...binds, ...this.arrivals(gpu), ...f.binds };
    if (parts.smoke) {
      f.soft.add('fire_smoke', parts.smoke, all);
      spend('fire pixels', parts.smoke[2] * parts.smoke[3] / (f.soft.px * f.soft.px));
    }
    const missing = notMade(gpu, [...(parts.ground ? ['fire_ground'] : []), ...(parts.flames ? ['fire_flames'] : [])]);
    f.waiting.push(...missing);
    if (!missing.length) this.drawn = { ground: parts.ground, flames: parts.flames, binds: all };
  }

  /** The parts of the target each program draws over (null: none reaches the view); `near`, smoke far off is unseen. */
  private parts(f: LiveFrame, near: boolean): { [k in keyof FireBoxes]: number[] | null } | null {
    const { ox, oy, s, w: W, h: H } = f;
    const view: Box = [-ox / s, -oy / s, (W - ox) / s, (H - oy) / s];
    const boxes = this.fire.boxes(f.moment.share, view, !near);
    const parts = { ground: partOf(boxes.ground, f), flames: partOf(boxes.flames, f), smoke: partOf(boxes.smoke, f) };
    return parts.ground || parts.flames || parts.smoke ? parts : null;
  }

  /** Draw the burning ground in `p`, as `frame` decided: the smoke lies over it, soft. */
  draw(p: Pass, _f: LiveFrame, trees: Texture): void { this.lay(p, 'fire_ground', this.drawn?.ground, trees); }

  /** Draw the flames over the smoke: they give light, and smoke over them would grey them. */
  above(p: Pass, _f: LiveFrame, trees: Texture): void { this.lay(p, 'fire_flames', this.drawn?.flames, trees); }

  private lay(p: Pass, name: string, rect: number[] | null | undefined, trees: Texture): void {
    if (!this.drawn || !rect) return;
    this.drawn.binds[BIND.treesTex] = trees;
    this.part(p, name, rect, this.drawn.binds);
  }

  private part(p: Pass, name: string, rect: number[], binds: Draw['binds']): void {
    spend('fire draws', 1);
    spend('fire pixels', rect[2] * rect[3]);
    p.draw(name, { rect, binds }, true);
  }
}
