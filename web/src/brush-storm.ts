// The storm of the Flood tool over the map (shaders/storm.wgsl, storm.ts): its cloud, rain and lightning drawn by the GPU on a
// canvas of its own over the map while the brush is held and the storm drifts away (what the rain floods is the Flood look's,
// the core's own water). The canvas and its GPU are made when the storm first shows; the canvas is hidden, and nothing
// drawn, while nothing shows.
import { Gpu, HeldGpu, Uniforms, notMade, openGpu } from './gpu';
import { GROUND_TEXELS, GroundCopy, MOST_DPR, ORIGIN_M } from './brush-fire';
import type { GroundWindow } from './map';

/** What the storm shows (storm.ts `Storm.spec`), places in m from the map's corner: the cell's middle and radius, how far
 * the cloud has grown, how hard it rains, how far it has come apart and how thin it is (0..1), the gust (0..1), the wind (m/s
 * east and south), its own number, and its bolts (where each strikes, how brightly it shines, its own number; where it leaves
 * the cloud, its height, and whether it stays in the cloud). */
export interface StormSpec {
  at: [number, number]; radiusM: number; grow: number; rain: number; decay: number; thin: number; gust: number; wind: [number, number]; seed: number;
  bolts: { to: [number, number]; power: number; seed: number; from: [number, number]; z: number; cloud: boolean }[];
}

/** The most bolts the program draws (storm.wgsl `Storm.to`). */
const BOLTS_MOST = 4;
/** The time the storm is drawn at wraps round after this many seconds (a float keeps its steps fine). */
const STORM_TIME_WRAP_S = 600;

export class BrushStorm {
  private canvas: HTMLCanvasElement | null = null;
  private gpu: HeldGpu | null = null;
  private ground = new GroundCopy();
  private opened = false;

  /** `over`: the canvas the map is drawn under; the storm's canvas stands before it. */
  constructor(private over: HTMLCanvasElement) {}

  /** Draw the storm `spec` (null: none; the canvas hides) at `now` (performance.now, ms) on a map whose corner is at (`ox`, `oy`)
   * css px and whose square takes `s` css px and `squareM` m. Returns whether it is drawn (false: its program is still being
   * made, and the caller asks again). */
  show(spec: StormSpec | null, now: number, ox: number, oy: number, s: number, squareM: number, groundOf: (rect: [number, number, number, number], n: number) => GroundWindow | null): boolean {
    if (!spec) { this.hide(); return true; }
    if (!this.opened) this.open();
    const gpu = this.gpu, cv = this.canvas;
    if (!gpu || !cv) return true;
    if (notMade(gpu as Gpu, ['storm']).length) return false;
    const dpr = Math.min(window.devicePixelRatio || 1, MOST_DPR), W = Math.round(this.over.clientWidth * dpr), H = Math.round(this.over.clientHeight * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    cv.style.display = '';
    const mpp = squareM / (s * dpr), cornerX = (-ox / s) * squareM, cornerY = (-oy / s) * squareM;
    const origin = [Math.floor(cornerX / ORIGIN_M) * ORIGIN_M, Math.floor(cornerY / ORIGIN_M) * ORIGIN_M];
    const at = (p: [number, number]) => [p[0] - origin[0], p[1] - origin[1]];
    const bolts = spec.bolts.slice(-BOLTS_MOST);
    const u = new Uniforms(5 + 2 * BOLTS_MOST + 1)
      .vec4(origin[0], origin[1], mpp, (now / 1000) % STORM_TIME_WRAP_S)
      .vec4(cornerX - origin[0], cornerY - origin[1], bolts.length, H * mpp)
      .vec4(...at(spec.at), spec.radiusM, spec.seed)
      .vec4(spec.grow, spec.rain, spec.decay, spec.gust)
      .vec4(...spec.wind, dpr, spec.thin);
    for (let k = 0; k < BOLTS_MOST; k++) { const b = bolts[k]; u.vec4(...(b ? [...at(b.to), b.power, b.seed] : [])); }
    for (let k = 0; k < BOLTS_MOST; k++) { const b = bolts[k]; u.vec4(...(b ? [...at(b.from), b.z, b.cloud ? 1 : 0] : [])); }
    const fine = groundOf([cornerX, cornerY, W * mpp, H * mpp], GROUND_TEXELS);
    u.vec4(...(fine ? fine.rect : [0, 0, 0, 0]));
    const ground = this.ground.texture(gpu, fine);
    gpu.begin();
    const pass = gpu.pass(null, [0, 0, 0, 0]);
    pass.draw('storm', { rect: [0, 0, W, H], binds: { 2: u.buffer, 7: ground } }, true);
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
