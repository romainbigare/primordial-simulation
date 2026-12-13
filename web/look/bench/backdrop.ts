// The still ground behind the animals: a flat colour with the scene's lakes and water strip, or a picture of the ground at the metres a pixel it was
// made at, drawn into a screen-sized texture and put on the screen by the page's own `plate_copy` program (shaders/plate_copy.wgsl).
import { Draw, Gpu, Texture } from '../../src/gpu';
import { BIND } from '../../src/layout';
import { USES } from '../../src/gpu-uses';
import type { BackgroundScene, WaterScene } from './scene';

/** The colour of ground and water where the scene gives none. */
const GROUND_COLOR = '#7d8f55', WATER_COLOR = '#3f6f8f';
/** The grid's lines: black a quarter as strong as the ground. */
const GRID_INK = 'rgba(0, 0, 0, 0.25)';

/** A picture of the ground (`png` bytes decoded), as the scene's background names it. */
export interface Ground { image: ImageBitmap; mpp: number; center: [number, number] }

/** The screen-sized ground: `w` x `h` device px, the camera's middle `at` (m from the scene's origin) and the metres a device px takes. */
export interface Frame { w: number; h: number; at: [number, number]; mpp: number }

/** Draw the ground of `bg` over `frame` onto a 2D canvas: its picture placed by its own metres a pixel, or its colour, and the water's strip. */
function paint(c: CanvasRenderingContext2D, frame: Frame, bg: BackgroundScene, ground: Ground | null, water: WaterScene | undefined): void {
  c.fillStyle = bg.color ?? GROUND_COLOR;
  c.fillRect(0, 0, frame.w, frame.h);
  if (bg.grid) {
    // (Lines every `grid` metres, one pixel wide, a little darker than the ground.)
    const step = bg.grid / frame.mpp, from = (axis: 0 | 1) => (((frame.w / 2 - frame.at[axis] / frame.mpp) % step) + step) % step;
    c.fillStyle = GRID_INK;
    for (let x = from(0); x < frame.w; x += step) c.fillRect(Math.round(x), 0, 1, frame.h);
    for (let y = from(1); y < frame.h; y += step) c.fillRect(0, Math.round(y), frame.w, 1);
  }
  if (ground) {
    const k = ground.mpp / frame.mpp, x = frame.w / 2 + (ground.center[0] - frame.at[0]) / frame.mpp - (ground.image.width * k) / 2, y = frame.h / 2 + (ground.center[1] - frame.at[1]) / frame.mpp - (ground.image.height * k) / 2;
    c.imageSmoothingQuality = 'high';
    c.drawImage(ground.image, x, y, ground.image.width * k, ground.image.height * k);
  }
  // (Where a metre of the scene lies, screen px.)
  const x = (m: number) => frame.w / 2 + (m - frame.at[0]) / frame.mpp, y = (m: number) => frame.h / 2 + (m - frame.at[1]) / frame.mpp;
  c.fillStyle = WATER_COLOR;
  for (const [lx, ly, r] of bg.lakes ?? []) { c.beginPath(); c.arc(x(lx), y(ly), r / frame.mpp, 0, 2 * Math.PI); c.fill(); }
  if (water) {
    c.fillStyle = water.color ?? WATER_COLOR;
    if (water.side === 'east') c.fillRect(x(water.at), 0, frame.w, frame.h);
    else if (water.side === 'west') c.fillRect(0, 0, x(-water.at), frame.h);
    else if (water.side === 'south') c.fillRect(0, y(water.at), frame.w, frame.h);
    else c.fillRect(0, 0, frame.w, y(-water.at));
  }
}

/** The bench draws its background picture into the canvas with `plate_copy`, a way the page does not (gpu-uses.ts), so it declares it. */
USES.plate_copy.push({ to: 'canvas', n: 1, blend: false });

/** The ground on `gpu`: draws a still picture under what the live layers draw. */
export class Backdrop {
  private canvas = document.createElement('canvas');
  private texture: Texture | null = null;
  constructor(private gpu: Gpu) {}

  /** Draw the ground of scene background `bg` as `frame` sees it onto the target, replacing what is there. */
  draw(frame: Frame, bg: BackgroundScene, ground: Ground | null, water: WaterScene | undefined): void {
    const c2 = this.canvas.getContext('2d')!;
    if (this.canvas.width !== frame.w || this.canvas.height !== frame.h) { this.canvas.width = frame.w; this.canvas.height = frame.h; }
    paint(c2, frame, bg, ground, water);
    if (this.texture?.w !== frame.w || this.texture?.h !== frame.h) {
      if (this.texture) this.gpu.drop(this.texture);
      this.texture = this.gpu.texture('bench ground', frame.w, frame.h, 'rgba8unorm');
    }
    this.gpu.write(this.texture, new Uint8Array(c2.getImageData(0, 0, frame.w, frame.h).data.buffer));
    const p = this.gpu.pass(null);
    const d: Draw = { rect: [0, 0, frame.w, frame.h], binds: { [BIND.picture]: this.texture } };
    p.draw('plate_copy', d, false);
    p.end();
  }
}
