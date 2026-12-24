// A window of the map as the GPU draws it (web/shaders/earth.wgsl): its fields (fields.ts) as textures, and the
// uniforms of the view it is drawn in.
import { Gpu, Texture, Sampler, Uniforms } from './gpu';
import { Fields, FIELD_TEXTURES } from './fields';
import { RGB } from './earth';
import { BIND } from './layout';
import { lowbias } from './seed';

/** The stops a layer's ramp holds at most (colour_spot.wgsl `Earth.ramp`). */
const RAMP_STOPS = 10;
/** Of the uniforms of colour_spot.wgsl (`Earth`), four-wide members. */
const EARTH_VEC4S = 6 + RAMP_STOPS;

/** The open sea's colour, which the page shows beyond the world's edge and the map fades into towards it (css `--sea`),
 * display colour 0..1, read once: the page's colours do not change. */
let seaColour: number[] | null = null;
export function openSea(): number[] {
  if (seaColour) return seaColour;
  const c = document.createElement('canvas').getContext('2d')!;
  c.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--sea').trim();
  return (seaColour = (c.fillStyle as string).match(/[0-9a-f]{2}/gi)?.map(h => parseInt(h, 16) / 255) ?? [1, 1, 1]);
}

/** The step, m, that the world's origin of a draw is a whole multiple of (colour_spot.wgsl `Earth.frame`). */
export const ORIGIN_STEP_M = 1024;

/** Where the pixels of a draw lie in the world, so no position is held in a float over a few kilometres from its origin:
 * the world's point under the target's first pixel, in double precision, as a whole multiple of `ORIGIN_STEP_M` (its
 * origin) and the small rest, the metres a pixel of the target takes, and the metres a pixel of the screen takes, which
 * the detail drawn is chosen by (`Earth.frame`: origin x, origin y, metres a pixel, metres a screen pixel; the rest x,
 * y). `left` and `top` are where the map's corner lies in the target, px. */
export function frameOf(left: number, top: number, mpp: number, seen: number): number[] {
  const x = -left * mpp, y = -top * mpp, hx = Math.floor(x / ORIGIN_STEP_M) * ORIGIN_STEP_M, hy = Math.floor(y / ORIGIN_STEP_M) * ORIGIN_STEP_M;
  return [hx, hy, mpp, seen, x - hx, y - hy, 0, 0];
}

/** The rectangle (west, north, east, south, m) that the pixels `rect` (x, y, w, h) of a draw of `frame` (`frameOf`) lie on. */
export function framedRect(frame: number[], rect: readonly number[]): [number, number, number, number] {
  const x = frame[0] + frame[4] + rect[0] * frame[2], y = frame[1] + frame[5] + rect[1] * frame[2];
  return [x, y, x + rect[2] * frame[2], y + rect[3] * frame[2]];
}

/** What the map draws: the Earth's colours, or a layer over them (its name, its ramp, and where it is of the
 * soil how it is drawn, `GROUND_LAYERS`; 0 not of the soil). */
export interface MapLook { mode: 'earth' | 'layer'; layer: string; ramp: RGB[]; ground: number }

/** Reduce both 32-bit words of the world seed to an exactly representable 24-bit float integer. */
export function sceneSeed(seed: number): number {
  const n = Number.isFinite(seed) ? Math.trunc(seed) : 0;
  return lowbias(n, Math.floor(n / 0x100000000), 0) & 0xffffff;
}

/** The uniforms of colour_spot.wgsl (`Earth`) for view `look`: how the fields are read (`Fields.look`), where they lie in
 * the world (`Fields.place`), the latitude band, the sea's level, m, where a pixel of the target lies in the world (`frameOf`), and the
 * open sea's colour (`openSea`) and the world scene seed (`sceneSeed`). */
export function earthUniforms(look: MapLook, read: number[], place: number[], band: Fields['band'], sea = 0, frame: number[] = [], seed = 0): ArrayBuffer {
  const mode = look.mode === 'earth' ? 0 : 1, u = new Uniforms(EARTH_VEC4S);
  u.vec4(...read).vec4(mode, look.ramp.length, sea, look.ground).vec4(...place).vec4(...frame.slice(0, 4)).vec4(frame[4] ?? 0, frame[5] ?? 0, ...band).vec4(...openSea(), sceneSeed(seed));
  for (let k = 0; k < RAMP_STOPS; k++) u.vec4(...(look.ramp[k] ?? [0, 0, 0]));
  return u.buffer;
}

/** The map of squares drawn from its fields: its textures, made on the GPU at its first draw, and the texture of the
 * layer the view draws. */
export class FieldWindow {
  private textures: Record<number, Texture> | null = null;
  private view: Texture | null = null;
  private viewKey = '';
  constructor(readonly fields: Fields) {}

  /** The bindings earth.wgsl reads for this window on `gpu` in view `look`. */
  binds(gpu: Gpu, look: MapLook): Record<number, ArrayBuffer | Texture | Sampler> {
    const f = this.fields, n = f.w * f.h;
    if (!this.textures) {
      this.textures = {};
      for (const t of FIELD_TEXTURES) { const tex = gpu.texture('fields', f.w, f.h, t.format); gpu.write(tex, f[t.field]); this.textures[t.binding] = tex; }
    }
    // The layer drawn, the first byte of the texel's four (none where the window does not hold it).
    const key = `${look.mode} ${look.layer}`;
    if (key !== this.viewKey) {
      const data = new Uint8Array(4 * n), plane = (name: string, ch: number) => {
        const k = f.names.indexOf(name);
        if (k >= 0) for (let i = 0; i < n; i++) data[4 * i + ch] = f.layers[k * n + i];
      };
      if (look.mode === 'layer') plane(look.layer, 0);
      this.view ??= gpu.texture('fields', f.w, f.h, 'rgba8unorm');
      gpu.write(this.view, data);
      this.viewKey = key;
    }
    return { ...this.textures, [BIND.earth]: earthUniforms(look, f.look, f.place, f.band, 0, [], f.seed), [BIND.viewField]: this.view!, [BIND.smoothSampler]: 'smooth' };
  }

  drop(gpu: Gpu | null): void {
    if (!gpu) return;
    for (const t of Object.values(this.textures ?? {})) gpu.drop(t);
    if (this.view) gpu.drop(this.view);
  }
}

