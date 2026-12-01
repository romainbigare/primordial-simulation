// The Meteor shower over the map (shaders/meteor.wgsl, meteor.ts): drawn by the GPU on a canvas of its own over the map
// while bodies fall or what they left shows, with the light of molten rock of web/textures/meteor.jpg (ambientCG's
// Lava001) for the cracks of a fresh crater's floor. The canvas and its GPU are made when the first body falls; the
// canvas is hidden, and nothing drawn, while nothing shows.
import { Gpu, HeldGpu, Texture, Uniforms, notMade, openGpu } from './gpu';
import { MOST_DPR, ORIGIN_M } from './brush-fire';

/** What the shower shows (meteor.ts `Shower.spec`), places in m from the map's corner: each body falling (where its
 * head is drawn, its radius, m, the share of its fall done; where the top of its trail is drawn, its whole fall, s,
 * its own number), and each landing (where, its crater's radius, m, its age, s; whether in liquid, how strong what it
 * left still is, 0..1, its own number, the heat left in its floor, 0..1); the wind, m/s east and south. */
export interface MeteorSpec {
  falling: { head: [number, number]; headM: number; done: number; top: [number, number]; fallS: number; seed: number }[];
  landed: { at: [number, number]; craterM: number; age: number; wet: boolean; strong: number; seed: number; heat: number }[];
  wind: [number, number];
}

/** The most bodies and landings the program draws (meteor.wgsl `head`, `hit`): the newest are kept. */
const SHOWER_MOST = 8;
/** The time the shower is drawn at wraps round after this many seconds (a float keeps its steps fine). */
const SHOWER_TIME_WRAP_S = 600;
/** The melt's light beside the page (web/textures/SOURCES.md `meteor.jpg`), and its side, texels; on a screen touched
 * with a finger, its file at half that side (as the water's, brush-wave.ts). */
const MELT_SIDE = matchMedia('(pointer: coarse)').matches ? 256 : 512;
const MELT_FILE = MELT_SIDE === 512 ? 'meteor.jpg' : `meteor@${MELT_SIDE}.jpg`;
/** Till the file is read, its texels are this: no light. */
const NO_MELT = 0;

export class BrushMeteor {
  private canvas: HTMLCanvasElement | null = null;
  private gpu: HeldGpu | null = null;
  private melt: Texture | null = null;
  private opened = false;

  /** `over`: the canvas the map is drawn under; the shower's canvas stands before it. */
  constructor(private over: HTMLCanvasElement) {}

  /** Draw the shower `spec` (null: none; the canvas hides) at `now` (performance.now, ms) on a map whose corner is at
   * (`ox`, `oy`) css px and whose square takes `s` css px and `squareM` m. Returns whether it is drawn (false: its
   * program is still being made, and the caller asks again). */
  show(spec: MeteorSpec | null, now: number, ox: number, oy: number, s: number, squareM: number): boolean {
    if (!spec || (!spec.falling.length && !spec.landed.length)) { this.hide(); return true; }
    if (!this.opened) this.open();
    const gpu = this.gpu, cv = this.canvas, melt = this.melt;
    if (!gpu || !cv || !melt) return true;
    if (notMade(gpu as Gpu, ['meteor']).length) return false;
    const dpr = Math.min(window.devicePixelRatio || 1, MOST_DPR), W = Math.round(this.over.clientWidth * dpr), H = Math.round(this.over.clientHeight * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    cv.style.display = '';
    const mpp = squareM / (s * dpr), cornerX = (-ox / s) * squareM, cornerY = (-oy / s) * squareM;
    const origin = [Math.floor(cornerX / ORIGIN_M) * ORIGIN_M, Math.floor(cornerY / ORIGIN_M) * ORIGIN_M];
    const falls = spec.falling.slice(-SHOWER_MOST), hits = spec.landed.slice(-SHOWER_MOST);
    const u = new Uniforms(3 + 4 * SHOWER_MOST).vec4(origin[0], origin[1], mpp, (now / 1000) % SHOWER_TIME_WRAP_S).vec4(cornerX - origin[0], cornerY - origin[1], falls.length, hits.length).vec4(...spec.wind);
    const at = (p: [number, number]) => [p[0] - origin[0], p[1] - origin[1]];
    for (let k = 0; k < SHOWER_MOST; k++) { const f = falls[k]; u.vec4(...(f ? [...at(f.head), f.headM, f.done] : [])); }
    for (let k = 0; k < SHOWER_MOST; k++) { const f = falls[k]; u.vec4(...(f ? [...at(f.top), f.fallS, f.seed] : [])); }
    for (let k = 0; k < SHOWER_MOST; k++) { const h = hits[k]; u.vec4(...(h ? [...at(h.at), h.craterM, h.age] : [])); }
    for (let k = 0; k < SHOWER_MOST; k++) { const h = hits[k]; u.vec4(...(h ? [h.wet ? 1 : 0, h.strong, h.seed, h.heat] : [])); }
    gpu.begin();
    const pass = gpu.pass(null, [0, 0, 0, 0]);
    pass.draw('meteor', { rect: [0, 0, W, H], binds: { 2: u.buffer, 3: melt, 4: 'tile' } }, true);
    pass.end();
    gpu.submit();
    return true;
  }

  /** Nothing shows: the canvas hides. */
  hide(): void { if (this.canvas) this.canvas.style.display = 'none'; }

  /** Make the canvas, open the GPU on it and begin to read the melt's file, once. */
  private open(): void {
    this.opened = true;
    const c = document.createElement('canvas');
    c.className = 'gpu';
    c.style.display = 'none';
    this.over.before(c);
    this.canvas = c;
    // (After a lost context its texture is filled again from its first level: its levels are made again.)
    this.gpu = openGpu(c, () => { if (this.melt) this.gpu?.mipmap(this.melt); }, true);
    if (!this.gpu) { c.remove(); this.canvas = null; return; }
    const gpu = this.gpu, t = gpu.texture('meteor', MELT_SIDE, MELT_SIDE, 'rgba8unorm', 1, Math.log2(MELT_SIDE) + 1);
    gpu.write(t, new Uint8Array(4 * MELT_SIDE * MELT_SIDE).fill(NO_MELT));
    gpu.mipmap(t);
    this.melt = t;
    fetch(MELT_FILE).then(r => (r.ok ? r.blob() : Promise.reject(new Error(`${MELT_FILE}: ${r.status}`))))
      .then(b => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }))
      .then(img => {
        const g = new OffscreenCanvas(img.width, img.height).getContext('2d')!;
        g.drawImage(img, 0, 0);
        img.close();
        if (this.melt !== t) return;
        gpu.write(t, new Uint8Array(g.getImageData(0, 0, MELT_SIDE, MELT_SIDE).data.buffer));
        gpu.mipmap(t);
      })
      .catch(e => reportError(new Error(`meteors: ${e instanceof Error ? e.message : e}`)));
  }
}
