// What the effects over the map share (the layers of the live layer in the air: air-meteor.ts, air-storm.ts, air-wave.ts,
// air-blow.ts, air-fire.ts): where the screen lies in metres of the world, the box of the screen a thing of the world
// covers, and the ground window the map reads back.
import type { Gpu, Texture } from './gpu';
import type { LiveFrame } from './live-pass';
import type { GroundWindow } from './map';

/** A whole multiple of this many m is the origin of a draw (shaders/lib/draw.wgsl `pix_origin`). */
const ORIGIN_M = 1024;
/** The texels of the ground window the effects read across the view (`MapView.groundWindow`). */
const GROUND_TEXELS = 256;
/** The time an effect is drawn at wraps round after this many seconds (a float keeps its steps fine). */
const TIME_WRAP_S = 600;

/** A rectangle of the world, m from the map's corner: x0, y0, x1, y1. */
export type Box = [number, number, number, number];

/** The box that reaches `r` m about the point `p`. */
export const boxAround = (p: [number, number], r: number): Box => [p[0] - r, p[1] - r, p[0] + r, p[1] + r];

/** The box that holds every box of `boxes` (null: none). */
export const joinedBox = (boxes: Box[]): Box | null =>
  boxes.reduce<Box | null>((a, b) => (a ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : b), null);

/** The screen of one frame, as the effects read it: the metres a pixel takes (`mpp`), the world's point under the first
 * pixel (`corner`, m), the origin the draws count from (`origin`, m), the screen's pixels and the page's time. */
export class AirFrame {
  readonly mpp: number;
  readonly corner: [number, number];
  readonly origin: [number, number];
  readonly W: number;
  readonly H: number;
  readonly squareM: number;
  /** The height of the view, m. */
  readonly viewM: number;
  readonly nowMs = performance.now();
  /** The time the noise of an effect drifts by, s. */
  readonly timeS = (this.nowMs / 1000) % TIME_WRAP_S;

  constructor(f: LiveFrame) {
    this.squareM = f.map.cellM;
    this.mpp = this.squareM / (f.s * f.d);
    this.corner = [(-f.ox / f.s) * this.squareM, (-f.oy / f.s) * this.squareM];
    this.origin = [Math.floor(this.corner[0] / ORIGIN_M) * ORIGIN_M, Math.floor(this.corner[1] / ORIGIN_M) * ORIGIN_M];
    this.W = Math.round(f.w * f.d);
    this.H = Math.round(f.h * f.d);
    this.viewM = this.H * this.mpp;
  }

  /** The place `p` (m from the map's corner) as a draw reads it, m from the origin. */
  at(p: [number, number]): [number, number] { return [p[0] - this.origin[0], p[1] - this.origin[1]]; }

  /** The pixels of the screen (x, y, w, h) the world's box `b` covers (null: none). */
  rect(b: Box | null): number[] | null {
    if (!b) return null;
    const x0 = Math.max(Math.floor((b[0] - this.corner[0]) / this.mpp), 0), y0 = Math.max(Math.floor((b[1] - this.corner[1]) / this.mpp), 0);
    const x1 = Math.min(Math.ceil((b[2] - this.corner[0]) / this.mpp), this.W), y1 = Math.min(Math.ceil((b[3] - this.corner[1]) / this.mpp), this.H);
    return x1 > x0 && y1 > y0 ? [x0, y0, x1 - x0, y1 - y0] : null;
  }
}

/** The ground window across the screen, as lib/ground_window.wgsl reads it: its texture and its rect (m; all 0, and a
 * texel of nothing, before there is one). */
export class AirGround {
  private blank: Texture | null = null;

  constructor(private window: (rect: Box, n: number) => GroundWindow | null) {}

  read(gpu: Gpu, a: AirFrame): { texture: Texture; rect: number[] } {
    const got = this.window([a.corner[0], a.corner[1], a.W * a.mpp, a.H * a.mpp], GROUND_TEXELS);
    if (got) return got;
    if (!this.blank) { this.blank = gpu.texture('ground', 1, 1, 'rgba8unorm'); gpu.write(this.blank, new Uint8Array(4)); }
    return { texture: this.blank, rect: [0, 0, 0, 0] };
  }

  lost(): void { this.blank = null; }
}
