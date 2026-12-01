// Tsunami's waves over the map while they are under way (shaders/wave.wgsl, god-wave.ts): drawn by the GPU on a canvas of
// its own over the map, with the water's foam and small waves of web/textures/water.png (the file beside the page the
// map's detail reads too, detail.ts) and the tsunami's foam and debris of web/textures/surge.png. The canvas and its GPU are made when the first wave is asked for; the canvas is
// hidden, and nothing drawn, while none is under way.
import { Gpu, HeldGpu, Texture, Uniforms, notMade, openGpu } from './gpu';
import type { RunUp, WaveSpec } from './god-wave';
import type { GroundWindow } from './map';
import { MOST_DPR, ORIGIN_M } from './brush-fire';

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
export interface SeaMask { sea: Uint8Array; rise: Float32Array; level: number; w: number; h: number }
/** The texels of the ground window the waves read across the view (`Map.groundWindow`). */
const GROUND_TEXELS = 256;
/** The ground's rise over the sea level (below it, a sea bed's: negative) is kept to this many m, as a signed square root
 * (wave.wgsl `ground_at`). */
const RISE_MAX_M = 256;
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

export class BrushWave {
  private canvas: HTMLCanvasElement | null = null;
  private gpu: HeldGpu | null = null;
  private water: Texture | null = null;
  private surge: Texture | null = null;
  private sea: Texture | null = null;
  private seaFrom: SeaMask | null = null;
  private ground: Texture | null = null;
  private groundFrom: GroundWindow | null = null;
  /** The core's run-ups the waves stand at, as one texture over the samples they hold (`reachTexture`), and its place. */
  private reach: Texture | null = null;
  private reachFrom: RunUp[] = [];
  private reachRect: [number, number, number, number] = [0, 0, 0, 0];
  private opened = false;

  /** `over`: the canvas the map is drawn under; the waves' canvas stands before it. */
  constructor(private over: HTMLCanvasElement) {}

  /** Draw the waves `spec` (null: none; the canvas hides) on a map whose corner is at (`ox`, `oy`) css px and whose
   * square takes `s` css px. Returns whether they are drawn (false: the program is still being made, and the caller
   * asks again). */
  show(spec: WaveSpec | null, ox: number, oy: number, s: number, squareM: number, mask: () => SeaMask | null, groundOf: (rect: [number, number, number, number], n: number) => GroundWindow | null): boolean {
    if (!spec) { this.hide(); return true; }
    if (!this.opened) this.open();
    const gpu = this.gpu, cv = this.canvas, water = this.water, surge = this.surge;
    if (!gpu || !cv || !water || !surge) return true;
    if (notMade(gpu as Gpu, ['wave']).length) return false;
    const dpr = Math.min(window.devicePixelRatio || 1, MOST_DPR), W = Math.round(this.over.clientWidth * dpr), H = Math.round(this.over.clientHeight * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    cv.style.display = '';
    const mpp = squareM / (s * dpr), cornerX = (-ox / s) * squareM, cornerY = (-oy / s) * squareM;
    const origin = [Math.floor(cornerX / ORIGIN_M) * ORIGIN_M, Math.floor(cornerY / ORIGIN_M) * ORIGIN_M];
    const sea = this.seaTexture(gpu, mask()), waves = spec.waves.slice(-WAVES_MOST), u = new Uniforms(7 + 2 * WAVES_MOST).vec4(origin[0], origin[1], mpp).vec4(cornerX - origin[0], cornerY - origin[1], waves.length);
    for (let k = 0; k < WAVES_MOST; k++) { const w = waves[k]; u.vec4(...(w ? [w.at[0] - origin[0], w.at[1] - origin[1], ...w.from] : [])); }
    for (let k = 0; k < WAVES_MOST; k++) { const w = waves[k]; u.vec4(...(w ? [w.radiusM, w.startM, w.age, w.travel] : [])); }
    const m = this.seaFrom, fine = groundOf([cornerX, cornerY, W * mpp, H * mpp], GROUND_TEXELS), ground = this.groundTexture(gpu, fine);
    const reach = this.reachTexture(gpu, waves.flatMap(w => w.reach), squareM);
    u.vec4(m ? 1 / (m.w * squareM) : 0, m ? 1 / (m.h * squareM) : 0, m ? 1 : 0, m ? m.level : 0).vec4(...waves.map(w => w.heightM)).vec4(...(fine ? fine.rect : [0, 0, 0, 0]));
    u.vec4(...waves.map(w => w.inlandM)).vec4(this.reachRect[0] - origin[0], this.reachRect[1] - origin[1], this.reachRect[2], this.reachRect[3]);
    gpu.begin();
    const pass = gpu.pass(null, [0, 0, 0, 0]);
    pass.draw('wave', { rect: [0, 0, W, H], binds: { 2: u.buffer, 3: water, 4: 'tile', 5: surge, 6: sea, 7: ground, 8: reach } }, true);
    pass.end();
    gpu.submit();
    return true;
  }

  /** The texture of the sea's squares `mask` (a 1 x 1 one of no sea where there is none), made again when the mask is
   * another. */
  private seaTexture(gpu: HeldGpu, mask: SeaMask | null): Texture {
    if (this.sea && this.seaFrom === mask) return this.sea;
    const w = mask ? mask.w * SHORE_TEXELS : 1, h = mask ? mask.h * SHORE_TEXELS : 1;
    const data = new Uint8Array(4 * w * h);
    if (mask) {
      // (As the map shades its relief: a quadratic B-spline through the squares, smooth across their edges, so no square
      // shows in the shore or in how far the water climbs.)
      const sea = splineUp(Float32Array.from(mask.sea), mask.w, mask.h, SHORE_TEXELS), rise = splineUp(mask.rise, mask.w, mask.h, SHORE_TEXELS);
      for (let i = 0; i < w * h; i++) {
        data[4 * i] = Math.round(255 * Math.min(Math.max(sea[i], 0), 1));
        // (The rise as a signed square root, 0.5 at the sea's level.)
        const r = Math.sqrt(Math.min(Math.abs(rise[i]) / RISE_MAX_M, 1)) * Math.sign(rise[i]);
        data[4 * i + 1] = Math.round(255 * (0.5 + 0.5 * r));
      }
    }
    if (this.sea) gpu.drop(this.sea);
    this.sea = gpu.texture('sea', w, h, 'rgba8unorm');
    gpu.write(this.sea, data);
    this.seaFrom = mask;
    return this.sea;
  }

  /** The texture of the core's run-ups `runs` (wave.wgsl `reach_tex`): over the box of the samples they hold, one
   * texel a sample, the highest level a surge stands at there over 0 m (red, m) and 1 where one holds it (green); made
   * again when the run-ups are others. Its place (`reachRect`): the west and north edges of its first texel, m from the
   * map's corner, a sample's side, m, and 1 (0: none, a 1 x 1 texture). */
  private reachTexture(gpu: HeldGpu, runs: RunUp[], squareM: number): Texture {
    if (this.reach && runs.length === this.reachFrom.length && runs.every((r, i) => r === this.reachFrom[i])) return this.reach;
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const r of runs) for (const k of r.k) {
      const x = k % r.across, y = Math.floor(k / r.across);
      [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
    }
    const some = runs.length > 0 && x1 >= x0, w = some ? x1 - x0 + 1 : 1, h = some ? y1 - y0 + 1 : 1;
    const data = new Float32Array(4 * w * h).fill(0);
    for (const r of runs) for (let i = 0; i < r.k.length; i++) {
      const t = (Math.floor(r.k[i] / r.across) - y0) * w + (r.k[i] % r.across) - x0;
      data[4 * t] = data[4 * t + 1] > 0 ? Math.max(data[4 * t], r.level[i]) : r.level[i];
      data[4 * t + 1] = 1;
    }
    const side = some ? squareM / runs[0].per : 0;
    this.reachRect = some ? [x0 * side, y0 * side, side, 1] : [0, 0, 0, 0];
    if (this.reach) gpu.drop(this.reach);
    this.reach = gpu.texture('reach', w, h, 'rgba32float');
    gpu.write(this.reach, data);
    this.reachFrom = runs;
    return this.reach;
  }

  /** The texture of the ground window `fine` (a 1 x 1 one where there is none), written again when the window is another. */
  private groundTexture(gpu: HeldGpu, fine: GroundWindow | null): Texture {
    if (this.ground && this.groundFrom === fine) return this.ground;
    const n = fine ? fine.n : 1;
    if (!this.ground || this.ground.w !== n) {
      if (this.ground) gpu.drop(this.ground);
      this.ground = gpu.texture('ground', n, n, 'rgba8unorm');
    }
    gpu.write(this.ground, fine ? fine.data : new Uint8Array(4));
    this.groundFrom = fine;
    return this.ground;
  }

  /** No waves: the canvas hides. */
  hide(): void { if (this.canvas) this.canvas.style.display = 'none'; }

  /** Make the canvas, open the GPU on it and begin to read the water's file, once. */
  private open(): void {
    this.opened = true;
    const c = document.createElement('canvas');
    c.className = 'gpu';
    c.style.display = 'none';
    this.over.before(c);
    this.canvas = c;
    // (After a lost context its textures are filled again from their first levels: their levels are made again.)
    this.gpu = openGpu(c, () => { for (const t of [this.water, this.surge]) if (t) this.gpu?.mipmap(t); }, true);
    if (!this.gpu) { c.remove(); this.canvas = null; return; }
    this.water = this.read(WATER_STRIP);
    this.surge = this.read(SURGE_STRIP);
  }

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
