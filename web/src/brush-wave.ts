// Tsunami's waves over the map while they are under way (shaders/wave.wgsl, god-wave.ts): drawn by the GPU on a canvas of
// its own over the map, with the water's foam and small waves of web/textures/water.png (the file beside the page the
// map's detail reads too, detail.ts). The canvas and its GPU are made when the first wave is asked for; the canvas is
// hidden, and nothing drawn, while none is under way.
import { Gpu, HeldGpu, Texture, Uniforms, notMade, openGpu } from './gpu';
import type { WaveSpec } from './god-wave';
import { MOST_DPR, ORIGIN_M } from './brush-fire';

/** The most waves drawn at once (wave.wgsl `Waves`): the newest are kept. */
const WAVES_MOST = 4;
/** The water's two layers beside the page (web/textures/SOURCES.md `water.png`), and the side of each, texels; on a
 * screen touched with a finger, the file at half that side (detail.ts `SIDE_MOST`). */
const WATER_SIDE = matchMedia('(pointer: coarse)').matches ? 256 : 512;
const WATER_FILE = WATER_SIDE === 512 ? 'water.png' : `water@${WATER_SIDE}.png`;
const WATER_LAYERS = 2;
/** Till the water's file is read, its texels are this: no slope, foam at half its lace. */
const NO_WATER = 128;

export class BrushWave {
  private canvas: HTMLCanvasElement | null = null;
  private gpu: HeldGpu | null = null;
  private water: Texture | null = null;
  private opened = false;

  /** `over`: the canvas the map is drawn under; the waves' canvas stands before it. */
  constructor(private over: HTMLCanvasElement) {}

  /** Draw the waves `spec` (null: none; the canvas hides) on a map whose corner is at (`ox`, `oy`) css px and whose
   * square takes `s` css px. Returns whether they are drawn (false: the program is still being made, and the caller
   * asks again). */
  show(spec: WaveSpec | null, ox: number, oy: number, s: number, squareM: number): boolean {
    if (!spec) { this.hide(); return true; }
    if (!this.opened) this.open();
    const gpu = this.gpu, cv = this.canvas, water = this.water;
    if (!gpu || !cv || !water) return true;
    if (notMade(gpu as Gpu, ['wave']).length) return false;
    const dpr = Math.min(window.devicePixelRatio || 1, MOST_DPR), W = Math.round(this.over.clientWidth * dpr), H = Math.round(this.over.clientHeight * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    cv.style.display = '';
    const mpp = squareM / (s * dpr), cornerX = (-ox / s) * squareM, cornerY = (-oy / s) * squareM;
    const origin = [Math.floor(cornerX / ORIGIN_M) * ORIGIN_M, Math.floor(cornerY / ORIGIN_M) * ORIGIN_M];
    const waves = spec.waves.slice(-WAVES_MOST), u = new Uniforms(2 + 2 * WAVES_MOST).vec4(origin[0], origin[1], mpp).vec4(cornerX - origin[0], cornerY - origin[1], waves.length);
    for (let k = 0; k < WAVES_MOST; k++) { const w = waves[k]; u.vec4(...(w ? [w.at[0] - origin[0], w.at[1] - origin[1], ...w.from] : [])); }
    for (let k = 0; k < WAVES_MOST; k++) { const w = waves[k]; u.vec4(...(w ? [w.radiusM, w.startM, w.age, w.travel] : [])); }
    gpu.begin();
    const pass = gpu.pass(null, [0, 0, 0, 0]);
    pass.draw('wave', { rect: [0, 0, W, H], binds: { 2: u.buffer, 3: water, 4: 'tile' } }, true);
    pass.end();
    gpu.submit();
    return true;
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
    // (After a lost context its texture is filled again from its first level: its levels are made again.)
    this.gpu = openGpu(c, () => { if (this.water) this.gpu?.mipmap(this.water); }, true);
    if (!this.gpu) { c.remove(); this.canvas = null; return; }
    this.read();
  }

  /** The water's texture, its texels the file's numbers as they are read (`NO_WATER` till then), with its levels. */
  private read(): void {
    const gpu = this.gpu;
    if (!gpu) return;
    const t = gpu.texture('wave', WATER_SIDE, WATER_SIDE, 'rgba8unorm', WATER_LAYERS, Math.log2(WATER_SIDE) + 1);
    gpu.write(t, new Uint8Array(4 * WATER_SIDE * WATER_SIDE * WATER_LAYERS).fill(NO_WATER));
    gpu.mipmap(t);
    this.water = t;
    fetch(WATER_FILE).then(r => (r.ok ? r.blob() : Promise.reject(new Error(`${WATER_FILE}: ${r.status}`))))
      .then(b => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }))
      .then(img => {
        const g = new OffscreenCanvas(img.width, img.height).getContext('2d')!;
        g.drawImage(img, 0, 0);
        img.close();
        if (this.water !== t) return;
        gpu.write(t, new Uint8Array(g.getImageData(0, 0, WATER_SIDE, WATER_SIDE * WATER_LAYERS).data.buffer));
        gpu.mipmap(t);
      })
      .catch(e => reportError(new Error(`waves: ${e instanceof Error ? e.message : e}`)));
  }
}
