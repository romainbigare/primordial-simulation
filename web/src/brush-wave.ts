// Tsunami's waves over the map while they are under way (shaders/wave.wgsl, god-wave.ts): drawn by the GPU over the map by
// the effects' canvas (brush-overlay.ts), with the water's foam and small waves of web/textures/water.png (the file beside
// the page the map's detail reads too, detail.ts) and the tsunami's foam and debris of web/textures/surge.png.
import { HeldGpu, Pass, Texture, Uniforms } from './gpu';
import type { WaveSpec } from './god-wave';
import type { BrushEffect, BrushFrame } from './brush-overlay';
import { BIND } from './layout';

/** The most waves drawn at once (wave.wgsl `Waves`): the newest are kept. */
const WAVES_MOST = 4;
/** The side of each layer of the strips beside the page (web/textures/SOURCES.md `water.png` and `surge.png`), texels;
 * on a screen touched with a finger, the file at half that side (detail.ts `SIDE_MOST`). */
const STRIP_SIDE = matchMedia('(pointer: coarse)').matches ? 256 : 512;
/** The water's strip and the tsunami's: each one's file stem and its layers. */
const WATER_STRIP = { stem: 'water', layers: 2 }, SURGE_STRIP = { stem: 'surge', layers: 3 };
/** Till a strip's file is read, its texels are this: no slope, foam at half its lace. */
const NO_STRIP = 128;
/** Which squares of the map are the sea's (a byte each, 1 the sea), `w` by `h` squares: the shore's place for the waves. */
export interface SeaMask { sea: Uint8Array; w: number; h: number }
/** The mask is drawn at this many texels a square. */
const SHORE_TEXELS = 8;

/** The field `f` of `w` x `h` squares at `k` texels a square, through a quadratic B-spline of the squares (the map's own
 * way to read its relief): smooth across the squares' edges. */
function splineUp(f: Float32Array, w: number, h: number, k: number): Float32Array {
  const out = new Float32Array(w * k * h * k);
  // The square nearest the point `p` (in squares, less half a square) and the weights of it and its two neighbours.
  const along = (p: number): [number, number[]] => {
    const i = Math.round(p), t = p - i, a = 0.5 * (0.5 - t) * (0.5 - t), c = 0.5 * (0.5 + t) * (0.5 + t);
    return [i, [a, 1 - a - c, c]];
  };
  for (let y = 0; y < h * k; y++) {
    const [iy, wy] = along((y + 0.5) / k - 0.5);
    for (let x = 0; x < w * k; x++) {
      const [ix, wx] = along((x + 0.5) / k - 0.5);
      let sum = 0;
      for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
        const yy = Math.min(Math.max(iy - 1 + j, 0), h - 1), xx = Math.min(Math.max(ix - 1 + i, 0), w - 1);
        sum += wy[j] * wx[i] * f[yy * w + xx];
      }
      out[y * w * k + x] = sum;
    }
  }
  return out;
}

export class BrushWave implements BrushEffect<WaveSpec> {
  programs = ['wave'];
  private gpu: HeldGpu | null = null;
  private water: Texture | null = null;
  private surge: Texture | null = null;
  private sea: Texture | null = null;
  private seaFrom: SeaMask | null = null;

  /** `mask`: the sea's squares of the world open now (null: none). */
  constructor(private mask: () => SeaMask | null) {}

  shows(): boolean { return true; }

  draw(pass: Pass, f: BrushFrame, spec: WaveSpec): void {
    const gpu = this.gpu, water = this.water, surge = this.surge;
    if (!gpu || !water || !surge) return;
    const { origin, corner, mpp, squareM } = f, at = (p: [number, number]) => f.at(p);
    const sea = this.seaTexture(gpu, this.mask()), waves = spec.waves.slice(-WAVES_MOST), u = new Uniforms(4 + 2 * WAVES_MOST).vec4(origin[0], origin[1], mpp).vec4(corner[0] - origin[0], corner[1] - origin[1], waves.length);
    for (let k = 0; k < WAVES_MOST; k++) { const w = waves[k]; u.vec4(...(w ? [...at(w.at), ...w.from] : [])); }
    for (let k = 0; k < WAVES_MOST; k++) { const w = waves[k]; u.vec4(...(w ? [w.radiusM, w.startM, w.age, w.travel] : [])); }
    const m = this.seaFrom, ground = f.groundWindow();
    u.vec4(m ? 1 / (m.w * squareM) : 0, m ? 1 / (m.h * squareM) : 0, m ? 1 : 0).vec4(...ground.rect);
    pass.draw('wave', { rect: [0, 0, f.W, f.H], binds: { [BIND.waves]: u.buffer, [BIND.waterTex]: water, [BIND.waterSampler]: 'tile', [BIND.surgeTex]: surge, [BIND.seaTex]: sea, [BIND.fineTex]: ground.texture } }, true);
  }

  /** The texture of the sea's squares `mask` (a 1 x 1 one of no sea where there is none), made again when the mask is
   * another. */
  private seaTexture(gpu: HeldGpu, mask: SeaMask | null): Texture {
    if (this.sea && this.seaFrom === mask) return this.sea;
    const w = mask ? mask.w * SHORE_TEXELS : 1, h = mask ? mask.h * SHORE_TEXELS : 1;
    const data = new Uint8Array(4 * w * h);
    if (mask) {
      // (As the map shades its relief: a quadratic B-spline through the squares, smooth across their edges, so no square
      // shows in the shore.)
      const sea = splineUp(Float32Array.from(mask.sea), mask.w, mask.h, SHORE_TEXELS);
      for (let i = 0; i < w * h; i++) data[4 * i] = Math.round(255 * Math.min(Math.max(sea[i], 0), 1));
    }
    if (this.sea) gpu.drop(this.sea);
    this.sea = gpu.texture('sea', w, h, 'rgba8unorm');
    gpu.write(this.sea, data);
    this.seaFrom = mask;
    return this.sea;
  }

  /** The GPU was opened: begin to read the water's file and the tsunami's. */
  open(gpu: HeldGpu): void {
    if (this.gpu) return;
    this.gpu = gpu;
    this.water = this.read(WATER_STRIP);
    this.surge = this.read(SURGE_STRIP);
  }

  /** After a lost context the strips' textures are filled again from their first levels: their levels are made again. */
  restored(gpu: HeldGpu): void { for (const t of [this.water, this.surge]) if (t) gpu.mipmap(t); }

  /** A strip's texture, its texels the file's numbers as they are read (`NO_STRIP` till then), with its levels. */
  private read(strip: { stem: string; layers: number }): Texture | null {
    const gpu = this.gpu;
    if (!gpu) return null;
    const side = STRIP_SIDE, file = side === 512 ? `${strip.stem}.png` : `${strip.stem}@${side}.png`;
    const t = gpu.texture(strip.stem, side, side, 'rgba8unorm', strip.layers, Math.log2(side) + 1);
    gpu.write(t, new Uint8Array(4 * side * side * strip.layers).fill(NO_STRIP));
    gpu.mipmap(t);
    fetch(file).then(r => (r.ok ? r.blob() : Promise.reject(new Error(`${file}: ${r.status}`))))
      .then(b => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }))
      .then(img => {
        const g = new OffscreenCanvas(img.width, img.height).getContext('2d')!;
        g.drawImage(img, 0, 0);
        img.close();
        gpu.write(t, new Uint8Array(g.getImageData(0, 0, side, side * strip.layers).data.buffer));
        gpu.mipmap(t);
      })
      .catch(e => reportError(new Error(`waves: ${e instanceof Error ? e.message : e}`)));
    return t;
  }
}
