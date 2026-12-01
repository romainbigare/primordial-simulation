// The fire in the Fire tool's brush while it holds heat (shaders/brushfire.wgsl): drawn by the GPU on a canvas of its own
// over the map, with the flames of the map's own fire (shaders/lib/flame.wgsl). The canvas and its GPU are made when the
// first brush fire is asked for, and the canvas is hidden, and nothing drawn, when none is.
import { Gpu, HeldGpu, Texture, Uniforms, notMade, openGpu } from './gpu';
import type { GroundWindow } from './map';

/** What the fire in the brush shows: where the brush is, m from the map's corner, its radius, m, how far the heat it holds
 * has lit the ground (0..1), and ms since the ground lit (less than 0: it has not). */
export interface BrushFireSpec { at: [number, number]; radiusM: number; progress: number; burstMs: number }

/** The breeze over the brush's fire, m/s east and south. */
const BREEZE_M_S = [2.5, 0.3];
/** The time the fire is drawn at wraps round after this many seconds (a float keeps its steps fine). */
const BRUSH_TIME_WRAP_S = 600;
/** The drawn area reaches this many radii to each side and below the brush, and this many above it (flames and smoke). */
const SIDE_RADII = 2.6, ABOVE_RADII = 4.2;
/** The fire is drawn at no more pixels a css pixel than this (a phone's screen has more than it needs). */
export const MOST_DPR = 2;
/** A whole multiple of this many m is the origin of a draw (shaders/lib/draw.wgsl `pix_origin`). */
export const ORIGIN_M = 1024;
/** The texels of the ground window a brush's canvas reads across the view (`Map.groundWindow`). */
export const GROUND_TEXELS = 256;

/** A brush canvas's copy of the ground window (`Map.groundWindow`, read by lib/ground_window.wgsl): a 1 x 1 texture where
 * there is none, written again when the window is another. */
export class GroundCopy {
  private tex: Texture | null = null;
  private from: GroundWindow | null = null;
  texture(gpu: HeldGpu, fine: GroundWindow | null): Texture {
    if (this.tex && this.from === fine) return this.tex;
    const n = fine ? fine.n : 1;
    if (!this.tex || this.tex.w !== n) {
      if (this.tex) gpu.drop(this.tex);
      this.tex = gpu.texture('ground', n, n, 'rgba8unorm');
    }
    gpu.write(this.tex, fine ? fine.data : new Uint8Array(4));
    this.from = fine;
    return this.tex;
  }
}

export class BrushFire {
  private canvas: HTMLCanvasElement | null = null;
  private gpu: HeldGpu | null = null;
  private opened = false;

  /** `over`: the canvas the map is drawn under; the fire's canvas stands before it. */
  constructor(private over: HTMLCanvasElement) {}

  /** Draw the fire `spec` (null: none; the canvas hides) at time `now` (performance.now, ms) on a map whose corner is at
   * (`ox`, `oy`) css px and whose square takes `s` css px and `squareM` m. Returns whether it is drawn (false: its
   * program is still being made, and the caller asks again). */
  show(spec: BrushFireSpec | null, now: number, ox: number, oy: number, s: number, squareM: number): boolean {
    if (!spec) { this.hide(); return true; }
    if (!this.opened) this.open();
    const gpu = this.gpu, cv = this.canvas;
    if (!gpu || !cv) return true;
    const missing = notMade(gpu as Gpu, ['brushfire']);
    if (missing.length) return false;
    const dpr = Math.min(window.devicePixelRatio || 1, MOST_DPR), W = Math.round(this.over.clientWidth * dpr), H = Math.round(this.over.clientHeight * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    cv.style.display = '';
    // The map's metres a pixel of this canvas, and the world's point under its first pixel.
    const mpp = squareM / (s * dpr), cornerX = (-ox / s) * squareM, cornerY = (-oy / s) * squareM;
    const origin = [Math.floor(cornerX / ORIGIN_M) * ORIGIN_M, Math.floor(cornerY / ORIGIN_M) * ORIGIN_M];
    const r = spec.radiusM / mpp, cx = (spec.at[0] - cornerX) / mpp, cy = (spec.at[1] - cornerY) / mpp;
    const x0 = Math.max(Math.floor(cx - SIDE_RADII * r), 0), x1 = Math.min(Math.ceil(cx + SIDE_RADII * r), W);
    const y0 = Math.max(Math.floor(cy - ABOVE_RADII * r), 0), y1 = Math.min(Math.ceil(cy + SIDE_RADII * r), H);
    gpu.begin();
    const pass = gpu.pass(null, [0, 0, 0, 0]);
    if (x1 > x0 && y1 > y0) {
      const u = new Uniforms(4).vec4(origin[0], origin[1], mpp).vec4(cornerX - origin[0], cornerY - origin[1])
        .vec4(spec.at[0] - origin[0], spec.at[1] - origin[1], spec.radiusM, spec.progress).vec4((now / 1000) % BRUSH_TIME_WRAP_S, spec.burstMs, ...BREEZE_M_S);
      pass.draw('brushfire', { rect: [x0, y0, x1 - x0, y1 - y0], binds: { 2: u.buffer } }, true);
    }
    pass.end();
    gpu.submit();
    return true;
  }

  /** No fire: the canvas hides. */
  hide(): void { if (this.canvas) this.canvas.style.display = 'none'; }

  /** Make the canvas and open the GPU on it, once. */
  private open(): void {
    this.opened = true;
    const c = document.createElement('canvas');
    c.className = 'gpu';
    c.style.display = 'none';
    this.over.before(c);
    this.canvas = c;
    this.gpu = openGpu(c, () => {}, true);
    if (!this.gpu) { c.remove(); this.canvas = null; }
  }
}
