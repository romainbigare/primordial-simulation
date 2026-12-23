// The fire in the Fire tool's brush while it holds heat (shaders/brushfire.wgsl), a layer of the live layer
// (live-pass.ts), with the flames of the map's own fire (shaders/lib/flame.wgsl).
import { Draw, Gpu, Pass, Texture, Uniforms, notMade } from './gpu';
import { BIND } from './layout';
import { AirFrame } from './air-frame';
import type { LiveFrame, LiveLayer, LiveNeed } from './live-pass';

/** What the fire in the brush shows: where the brush is, m from the map's corner, its radius, m, how far the heat it holds
 * has lit the ground (0..1), and ms since the ground lit (less than 0: it has not). */
export interface BrushFireSpec { at: [number, number]; radiusM: number; progress: number; burstMs: number }

/** The breeze over the brush's fire, m/s east and south. */
const BREEZE_M_S = [2.5, 0.3];
/** The drawn area reaches this many radii to each side and below the brush, and this many above it (flames and smoke). */
const SIDE_RADII = 2.6, ABOVE_RADII = 4.2;

export class BrushFireLayer implements LiveLayer {
  readonly name = 'brushfire';
  readonly effect = true;
  private readonly need: LiveNeed = { moves: false, nextMs: Infinity };
  private drawn: { rect: number[]; binds: Draw['binds'] } | null = null;

  /** `read`: the brush's fire now (null: none); `arrivals`: the bindings that say where a flood's liquid has come
   * (flood-live.ts `arrivals`). */
  constructor(private read: (nowMs: number) => BrushFireSpec | null, private arrivals: (gpu: Gpu) => Draw['binds']) {}

  warm(gpu: Gpu): void { notMade(gpu, ['brushfire']); }

  frame(f: LiveFrame): LiveNeed {
    this.drawn = null;
    const a = new AirFrame(f), spec = this.read(a.nowMs);
    let rect: number[] | null = null;
    if (spec) {
      const [x, y] = spec.at, r = spec.radiusM;
      rect = a.rect([x - SIDE_RADII * r, y - ABOVE_RADII * r, x + SIDE_RADII * r, y + SIDE_RADII * r]);
    }
    if (spec && rect) {
      const missing = notMade(f.gpu, ['brushfire']);
      f.waiting.push(...missing);
      const { origin, corner, mpp } = a;
      const u = new Uniforms(4).vec4(origin[0], origin[1], mpp).vec4(corner[0] - origin[0], corner[1] - origin[1], f.budget.embers)
        .vec4(...a.at(spec.at), spec.radiusM, spec.progress).vec4(a.timeS, spec.burstMs, ...BREEZE_M_S);
      if (!missing.length) this.drawn = { rect, binds: { ...this.arrivals(f.gpu), ...f.binds, [BIND.brush]: u.buffer } };
    }
    this.need.moves = rect !== null;
    this.need.trees = this.drawn !== null;
    return this.need;
  }

  above(p: Pass, _f: LiveFrame, trees: Texture): void {
    if (this.drawn) p.draw('brushfire', { rect: this.drawn.rect, binds: { ...this.drawn.binds, [BIND.treesTex]: trees } }, true);
  }
}
