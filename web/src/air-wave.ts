// Tsunami's waves, a layer of the live layer (live-pass.ts, shaders/wave.wgsl, god-wave.ts) while waves are under way,
// with the water's foam and small waves of web/textures/water.png (the file beside the page the map's detail reads too,
// detail.ts) and the tsunami's foam and debris of web/textures/surge.png. One draw over the box of the waves.
import { Draw, Gpu, Pass, Texture, Uniforms, notMade } from './gpu';
import type { WaveSpec, Wave } from './god-wave';
import { ASHORE_RADII, BIND, WAVE_BOW_RADII, WAVE_FADE_RADII, WAVE_RAGGED_RADII, WAVE_SHADOW_RADII, WAVE_WIDTH_FAR } from './layout';
import { AirFrame, AirGround, Box, boxAround, joinedBox } from './air-frame';
import type { LiveFrame, LiveLayer, LiveNeed } from './live-pass';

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

/** A wave's front is ragged by this many times `WAVE_RAGGED_RADII` at most, and its sides are gone this share past its
 * width (wave.wgsl's noises at their ends). */
const RAGGED_MOST = 1.52, SIDES_MOST = 1.3;

/** The box of wave `w`: of a ring the disc it has run out to, of a front its band across the way it comes from. */
function waveBox(w: Wave): Box {
  const r = w.radiusM, front = w.age < w.travel ? w.startM * (1 - w.age / w.travel) : 0;
  const [fx, fy] = w.from, ragged = RAGGED_MOST * WAVE_RAGGED_RADII;
  const ahead = (WAVE_SHADOW_RADII + 0.1 + ragged) * r, behind = (WAVE_FADE_RADII + WAVE_BOW_RADII + ragged) * r;
  if (fx * fx + fy * fy < 0.25) return boxAround(w.at, w.startM - front + ahead);
  const half = SIDES_MOST * (ASHORE_RADII * r + WAVE_WIDTH_FAR * front);
  const corner = (a: number, b: number): Box => boxAround([w.at[0] + fx * a - fy * b, w.at[1] + fy * a + fx * b], 0);
  return joinedBox([front - ahead, front + behind].flatMap(a => [corner(a, -half), corner(a, half)]))!;
}

export class WaveLayer implements LiveLayer {
  readonly name = 'wave';
  readonly effect = true;
  private readonly need: LiveNeed = { moves: false, nextMs: Infinity };
  private drawn: { rect: number[]; binds: Draw['binds'] } | null = null;
  private gpu: Gpu | null = null;
  private water: Texture | null = null;
  private surge: Texture | null = null;
  private sea: Texture | null = null;
  private seaFrom: SeaMask | null = null;

  /** `read`: the waves now (null: none); `coming`: whether one is still to show; `mask`: the sea's squares of the world
   * open now (null: none); `ground`: the ground window the shore is read from. */
  constructor(private read: (nowMs: number) => WaveSpec | null, private coming: (nowMs: number) => boolean, private mask: () => SeaMask | null, private ground: AirGround) {}

  /** Make the program and read the strips, before the first stroke. */
  warm(gpu: Gpu): void {
    notMade(gpu, ['wave', 'shore']);
    this.open(gpu);
  }

  frame(f: LiveFrame): LiveNeed {
    this.drawn = null;
    const a = new AirFrame(f), spec = this.read(a.nowMs), waves = spec?.waves.slice(-WAVES_MOST) ?? [];
    const rect = a.rect(joinedBox(waves.map(waveBox)));
    if (rect) {
      this.open(f.gpu);
      const missing = notMade(f.gpu, ['wave']);
      f.waiting.push(...missing);
      if (!missing.length) this.drawn = { rect, binds: this.binds(f, a, waves) };
    }
    this.need.water = this.drawn !== null;
    this.need.moves = rect !== null || this.coming(a.nowMs);
    return this.need;
  }

  draw(p: Pass): void { if (this.drawn) p.draw('wave', this.drawn, true); }

  private binds(f: LiveFrame, a: AirFrame, waves: Wave[]): Draw['binds'] {
    const { origin, corner, mpp, squareM } = a, at = (p: [number, number]) => a.at(p);
    const sea = this.seaTexture(f.gpu, this.mask()), u = new Uniforms(4 + 2 * WAVES_MOST).vec4(origin[0], origin[1], mpp).vec4(corner[0] - origin[0], corner[1] - origin[1], waves.length);
    for (let k = 0; k < WAVES_MOST; k++) { const w = waves[k]; u.vec4(...(w ? [...at(w.at), ...w.from] : [])); }
    for (let k = 0; k < WAVES_MOST; k++) { const w = waves[k]; u.vec4(...(w ? [w.radiusM, w.startM, w.age, w.travel] : [])); }
    const m = this.seaFrom, ground = this.ground.read(f.gpu, a);
    u.vec4(m ? 1 / (m.w * squareM) : 0, m ? 1 / (m.h * squareM) : 0, m ? 1 : 0).vec4(...ground.rect);
    return { [BIND.waves]: u.buffer, [BIND.waterTex]: this.water!, [BIND.waterSampler]: 'tile', [BIND.surgeTex]: this.surge!, [BIND.seaTex]: sea, [BIND.fineTex]: ground.texture };
  }

  /** After a lost context the strips' textures are filled again from their first levels: their levels are made again. */
  lost(): void { if (this.gpu) for (const t of [this.water, this.surge]) if (t) this.gpu.mipmap(t); }

  /** The texture of the sea's squares `mask` (a 1 x 1 one of no sea where there is none), made again when the mask is
   * another. */
  private seaTexture(gpu: Gpu, mask: SeaMask | null): Texture {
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

  /** Begin to read the water's file and the tsunami's. */
  private open(gpu: Gpu): void {
    if (this.gpu) return;
    this.gpu = gpu;
    this.water = this.load(WATER_STRIP);
    this.surge = this.load(SURGE_STRIP);
  }

  /** A strip's texture, its texels the file's numbers as they are read (`NO_STRIP` till then), with its levels. */
  private load(strip: { stem: string; layers: number }): Texture | null {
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
