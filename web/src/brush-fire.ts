// The fire in the Fire tool's brush while it holds heat (shaders/brushfire.wgsl): drawn by the GPU over the map by the
// effects' canvas (brush-overlay.ts), with the flames of the map's own fire (shaders/lib/flame.wgsl).
import { Pass, Uniforms } from './gpu';
import { TIME_WRAP_S, type BrushEffect, type BrushFrame } from './brush-overlay';
import { BIND } from './layout';

/** What the fire in the brush shows: where the brush is, m from the map's corner, its radius, m, how far the heat it holds
 * has lit the ground (0..1), and ms since the ground lit (less than 0: it has not). */
export interface BrushFireSpec { at: [number, number]; radiusM: number; progress: number; burstMs: number }

/** The breeze over the brush's fire, m/s east and south. */
const BREEZE_M_S = [2.5, 0.3];
/** The drawn area reaches this many radii to each side and below the brush, and this many above it (flames and smoke). */
const SIDE_RADII = 2.6, ABOVE_RADII = 4.2;

export class BrushFire implements BrushEffect<BrushFireSpec> {
  programs = ['brushfire'];

  shows(): boolean { return true; }

  draw(pass: Pass, f: BrushFrame, spec: BrushFireSpec): void {
    const { mpp, origin, corner, W, H } = f;
    const r = spec.radiusM / mpp, cx = (spec.at[0] - corner[0]) / mpp, cy = (spec.at[1] - corner[1]) / mpp;
    const x0 = Math.max(Math.floor(cx - SIDE_RADII * r), 0), x1 = Math.min(Math.ceil(cx + SIDE_RADII * r), W);
    const y0 = Math.max(Math.floor(cy - ABOVE_RADII * r), 0), y1 = Math.min(Math.ceil(cy + SIDE_RADII * r), H);
    if (x1 <= x0 || y1 <= y0) return;
    const u = new Uniforms(4).vec4(origin[0], origin[1], mpp).vec4(corner[0] - origin[0], corner[1] - origin[1])
      .vec4(spec.at[0] - origin[0], spec.at[1] - origin[1], spec.radiusM, spec.progress).vec4((f.now / 1000) % TIME_WRAP_S, spec.burstMs, ...BREEZE_M_S);
    pass.draw('brushfire', { rect: [x0, y0, x1 - x0, y1 - y0], binds: { [BIND.brush]: u.buffer } }, true);
  }
}
