// The map's shared shapes: the view, the pictures it is drawn into, where a draw goes, what others draw over it.
import type { Draw, Gpu, Pass, Texture } from './gpu';
import type { Camera } from './gesture';
import type { Motion } from './beat';

/** The part of the map in view: its window in squares (clipped to the map), the pixels a square takes, and the zoom (1: the map fits). */
export interface View { x: number; y: number; w: number; h: number; s: number; zoom: number }

/** A picture the map was drawn into: its texture, the square at its top-left corner (x, y, squares), the squares it
 * spans across and down, the look and canvas it was drawn for (`MapView.lookKey`), whether its mip levels are made
 * (only once it is shown smaller than it was drawn, `compose`: most are never), the texture the map was drawn into (`drawn`:
 * the one whose trees' depth the live layer reads, also where the water's beat shows another texture), and its moving water (beat.ts; null: none
 * moves, or it is not drawn at the screen's pixels). */
export interface Pic { t: Texture; drawn: Texture; x: number; y: number; w: number; h: number; look: string; mipped: boolean; motion: Motion | null }
/** The picture texture `t` holds, drawn with camera `cam` (css px a square, the map's corner, css px) at `k` of its
 * pixels a css pixel, with its moving water `motion`. */
export function picOf(t: Texture, cam: Camera, k: number, look: string, motion: Motion | null = null): Pic {
  return { t, drawn: t, x: -cam.ox / cam.s, y: -cam.oy / cam.s, w: t.w / k / cam.s, h: t.h / k / cam.s, look, mipped: false, motion };
}

/** Where a draw of the map goes: the texture, what it is first filled with, the part of it drawn (x, y, w, h px), and
 * (for a picture that holds moving water) the two textures beside it that the live map writes its moving water to
 * (lib/motion.wgsl), and the places of the copies of the map it draws (beat.ts `Motion.copies`). */
export interface Target { into: Texture; clear?: number[]; clip?: number[]; data?: Texture[]; copies?: Motion['copies'] }

/** The last picture of the map drawn (`MapView.picture`): its pixels (RGBA, rows from the top) and the box of the
 * canvas it covers now (css px: x, y, w, h). */
export interface MapPicture { w: number; h: number; data: Uint8Array; box: [number, number, number, number] }

/** Drawn on the GPU over the map by another module, in the map's pass, at every frame: what it works out before the
 * pass, where the map's corner is at (ox, oy) css px, a square takes `s` css px, a css px `d` px of the target and
 * `seen` px of the screen (its detail is chosen by the screen's), and the view is `w` x `h` css px, of which only the
 * part `clip` of the target (x, y, w, h px) is drawn where given, with what changes in time as it stands at `now`
 * (performance.now, ms: the time the ground is drawn at, `fireTime`), adding to `waiting` the programs it goes without
 * as they are not made yet (`prepare`); its draw in the pass; and what the live map's
 * ground draws of it, with a square taking `s` css px and a css px `seen` px of the screen (`under`, its bindings). */
export interface GpuLayer {
  prepare(gpu: Gpu, ox: number, oy: number, s: number, d: number, seen: number, w: number, h: number, now: number, waiting: string[], clip?: number[]): void;
  draw(p: Pass): void;
  under(gpu: Gpu, s: number, seen: number): Draw['binds'];
  /** The period, ms, at which what the layer draws moves in real time (none: it holds still): the map is drawn anew at it (`betweenSoon`). */
  moving?(): number | null;
}

/** The sharp picture being drawn once the view rests: its tiles to draw (x, y, w, h device px), the copies' places
 * (css px), the device pixels a css pixel, the view it is of (`viewKey`), the texture it is drawn into (out of
 * sight, shown once whole: `MapView.sharpenSoon`), the time its tiles drawn so far took the GPU, ms, and the camera it
 * is drawn with. */
export interface Sharpening { tiles: number[][]; xs: number[]; d: number; key: string; into: Texture; ms: number; cam: Camera; motion: Motion }

/** A window of the ground (`Map.groundWindow`): the rect it holds (m), its texels a side and their bytes, row by row from the
 * north-west: red and green the height as a 16-bit number (1/16 m over -256 m), blue the depth of the liquid standing over
 * the ground as a square root of its share of 64 m (shaders/shore.wgsl). */
export interface GroundWindow { rect: [number, number, number, number]; n: number; data: Uint8Array; ground: string; at: number }

/** A rectangle of the target, px: x0, y0, x1, y1. */
export type Rect = [number, number, number, number];
