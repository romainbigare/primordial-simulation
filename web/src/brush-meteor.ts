// The Meteor shower over the map (shaders/meteor.wgsl, meteor.ts): its fall and its blast, drawn by the GPU on a canvas
// of its own over the map while bodies fall or their blasts show (what burns after is the Fire look's, fire.ts; its
// waves in liquid the Tsunami's, brush-wave.ts; its crater the ground's). The canvas and its GPU are made when the first
// body falls; the canvas is hidden, and nothing drawn, while nothing shows.
import { Gpu, HeldGpu, Texture, Uniforms, notMade, openGpu } from './gpu';
import { GROUND_TEXELS, GroundCopy, MOST_DPR, ORIGIN_M } from './brush-fire';
import type { GroundWindow } from './map';

/** What the shower shows (meteor.ts `Shower.spec`), places in m from the map's corner: each body falling (where its
 * head is drawn, its radius, m, the share of its fall done; where the top of its trail is drawn, its whole fall, s,
 * its own number; the points on the ground under its head and under the top of its trail), and each landing (where,
 * its crater's radius, m, its age, s; whether in liquid, how strong what it left still is, 0..1, its own number); the
 * wind, m/s east and south. */
export interface MeteorSpec {
  falling: { head: [number, number]; headM: number; done: number; top: [number, number]; fallS: number; seed: number; under: [number, number]; underTop: [number, number] }[];
  landed: { at: [number, number]; craterM: number; age: number; wet: boolean; strong: number; seed: number }[];
  wind: [number, number];
}

/** The most bodies and landings the program draws (meteor.wgsl `head`, `hit`): the newest are kept. */
const SHOWER_MOST = 8;
/** The time the shower is drawn at wraps round after this many seconds (a float keeps its steps fine). */
const SHOWER_TIME_WRAP_S = 600;
/** The share of the canvas's pixels along each axis the clouds and their shadows are drawn at (cloud.wgsl): they are soft, and
 * their march is the shower's dearest work, so a quarter of the pixels draw them as well as all. */
const CLOUD_SHARE = 0.5;
/** The format of the clouds' texture: linear light as 8-bit sRGB, which keeps the soot's dark tones finely. */
const CLOUD_FORMAT = 'rgba8unorm-srgb';

export class BrushMeteor {
  private canvas: HTMLCanvasElement | null = null;
  private gpu: HeldGpu | null = null;
  private ground = new GroundCopy();
  /** The clouds' texture, at `CLOUD_SHARE` of the canvas's pixels. */
  private clouds: Texture | null = null;
  private opened = false;

  /** `over`: the canvas the map is drawn under; the shower's canvas stands before it. */
  constructor(private over: HTMLCanvasElement) {}

  /** Draw the shower `spec` (null: none; the canvas hides) at `now` (performance.now, ms) on a map whose corner is at
   * (`ox`, `oy`) css px and whose square takes `s` css px and `squareM` m. Returns whether it is drawn (false: its
   * program is still being made, and the caller asks again). */
  show(spec: MeteorSpec | null, now: number, ox: number, oy: number, s: number, squareM: number, groundOf: (rect: [number, number, number, number], n: number) => GroundWindow | null): boolean {
    if (!spec || (!spec.falling.length && !spec.landed.length)) { this.hide(); return true; }
    if (!this.opened) this.open();
    const gpu = this.gpu, cv = this.canvas;
    if (!gpu || !cv) return true;
    if (notMade(gpu as Gpu, ['meteor', 'cloud']).length) return false;
    const dpr = Math.min(window.devicePixelRatio || 1, MOST_DPR), W = Math.round(this.over.clientWidth * dpr), H = Math.round(this.over.clientHeight * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    cv.style.display = '';
    const mpp = squareM / (s * dpr), cornerX = (-ox / s) * squareM, cornerY = (-oy / s) * squareM;
    const origin = [Math.floor(cornerX / ORIGIN_M) * ORIGIN_M, Math.floor(cornerY / ORIGIN_M) * ORIGIN_M];
    const falls = spec.falling.slice(-SHOWER_MOST), hits = spec.landed.slice(-SHOWER_MOST);
    const at = (p: [number, number]) => [p[0] - origin[0], p[1] - origin[1]];
    const fine = groundOf([cornerX, cornerY, W * mpp, H * mpp], GROUND_TEXELS);
    // The shower as the program reads it, its pixels `m` metres across.
    const shower = (m: number) => {
      const u = new Uniforms(4 + 5 * SHOWER_MOST).vec4(origin[0], origin[1], m, (now / 1000) % SHOWER_TIME_WRAP_S).vec4(cornerX - origin[0], cornerY - origin[1], falls.length, hits.length).vec4(...spec.wind, H * mpp);
      for (let k = 0; k < SHOWER_MOST; k++) { const f = falls[k]; u.vec4(...(f ? [...at(f.head), f.headM, f.done] : [])); }
      for (let k = 0; k < SHOWER_MOST; k++) { const f = falls[k]; u.vec4(...(f ? [...at(f.top), f.fallS, f.seed] : [])); }
      for (let k = 0; k < SHOWER_MOST; k++) { const f = falls[k]; u.vec4(...(f ? [...at(f.under), ...at(f.underTop)] : [])); }
      for (let k = 0; k < SHOWER_MOST; k++) { const h = hits[k]; u.vec4(...(h ? [...at(h.at), h.craterM, h.age] : [])); }
      for (let k = 0; k < SHOWER_MOST; k++) { const h = hits[k]; u.vec4(...(h ? [h.wet ? 1 : 0, h.strong, h.seed] : [])); }
      return u.vec4(...(fine ? fine.rect : [0, 0, 0, 0])).buffer;
    };
    const ground = this.ground.texture(gpu, fine);
    gpu.begin();
    const cw = Math.max(1, Math.round(W * CLOUD_SHARE)), ch = Math.max(1, Math.round(H * CLOUD_SHARE));
    if (this.clouds?.w !== cw || this.clouds.h !== ch) {
      if (this.clouds) gpu.drop(this.clouds);
      this.clouds = gpu.texture('meteor', cw, ch, CLOUD_FORMAT, 1, 1, true);
    }
    // Each landing's cloud over those before it, at the share of the canvas's pixels (a pixel of it takes `mpp / share` m).
    const low = gpu.pass(this.clouds, [0, 0, 0, 0]);
    const cloudShower = shower((mpp * W) / cw);
    hits.forEach((_, k) => low.draw('cloud', { rect: [0, 0, cw, ch], binds: { 2: cloudShower, 3: new Uniforms(1).vec4(k).buffer } }, true));
    low.end();
    const pass = gpu.pass(null, [0, 0, 0, 0]);
    pass.draw('meteor', { rect: [0, 0, W, H], binds: { 2: shower(mpp), 7: ground, 8: this.clouds, 9: 'smooth' } }, true);
    pass.end();
    gpu.submit();
    return true;
  }

  /** Nothing shows: the canvas hides. */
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
