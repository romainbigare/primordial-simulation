// The rock of each of the terrain's samples as the GPU reads it (lib/rock.wgsl): the ground's own (ground.ts `rock`),
// with the loose ground edits moved set in it as the core will build it (the preview), and the soil's grain over it
// (land.ts).
import { Box, Gpu, Texture } from './gpu';
import type { GroundTiles, Preview } from './ground';
import { half, unhalf } from './canopy';
import type { SamplesOf } from './land-laws';
import { boxOf, forBox, rowsOf } from './land-grid';
import type { Steps } from './month-stage';

/** The rows of samples a step of the grain's sums takes. */
const GRAIN_ROWS_A_STEP = 16;

/** Before the rock of the samples came, the ground is drawn as if its loose ground were this deep, m: no bed shows. */
const NO_ROCK_YET_M = 1;
/** The sample planes, one array layer each, in the order written by ground/rock.rs. */
export const ROCK_PLANES = 9;

export class LandRock {
  /** The rock of each sample on the GPU (ground.ts `rock`), and the version of the ground's rock it holds (ground.ts
   * `rockVersion`; before it came: loose ground of `NO_ROCK_YET_M` everywhere). */
  private tex: Texture | null = null;
  private at = -1;
  /** The rock as the GPU holds it: the ground's own (ground.ts `rock`, one copy on the page), in which the loose ground
   * of the samples edits moved since it came is set as the core will build them (`preview`). Of each sample, whether
   * the preview sets it (`laid`), the loose ground it sets, m, and the ground's own loose ground there that it took the
   * place of (to put back; known once the rock came); the box of the samples it sets (null: none); the box of the
   * rock's first plane still to send, and the rows of all nine planes a build laid anew still to send (`rockLaid`;
   * none: null). */
  private shown: Uint16Array | null = null;
  private laid: Uint8Array;
  private loose: Float32Array;
  private own: Uint16Array;
  private looseIn: Box | null = null;
  private box: Box | null = null;
  private laidRows: [number, number] | null = null;
  /** Of each square, the mean of its samples' shares of coarse and fine grain (the rock's third plane), and the version
   * of the rock they are of (`grainShift`). */
  private grainOf: { version: number; coarse: Float32Array; fine: Float32Array } | null = null;
  /** The rows of samples a build laid anew in the rock since the grain was last summed (`grainShift`; none: null). */
  private grainRows: [number, number] | null = null;
  /** How many times the rock was sent to the GPU. */
  written = 0;

  constructor(private readonly tiles: GroundTiles, private readonly samples: SamplesOf) {
    const n = samples.across * samples.down;
    this.laid = new Uint8Array(n); this.loose = new Float32Array(n); this.own = new Uint16Array(n);
    tiles.onRows = rows => this.rockLaid(rows);
  }

  /** A build laid the rows of samples `rows` [from, to) anew in the rock (ground.ts `rebuilt`, in place: the rock the
   * GPU holds is the same array): the preview's loose ground is set again over those rows, all nine planes of them are
   * sent, and the grain of their squares is summed again. */
  private rockLaid(rows: [number, number]): void {
    this.grainRows = rowsOf(rows, this.grainRows);
    if (!this.shown) return;
    if (this.looseIn) this.overlay(this.looseIn, rows);
    this.laidRows = rowsOf(rows, this.laidRows);
  }

  /** The loose ground of the samples edits moved, `p.loose` over the window of `box` (null: none), set in the rock the
   * GPU holds, the ground's own kept first. */
  preview(p: Preview, box: Box | null): void {
    const across = this.samples.across, [x0, y0, w, h] = p.window;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) this.layLoose((y0 + y) * across + x0 + x, p.loose[y * w + x]);
    this.looseIn = boxOf(this.looseIn, box);
    if (this.shown) this.box = boxOf(this.box, box);
  }

  /** The preview held taken away: the ground's own loose ground put back in the rock the GPU holds. */
  clearPreview(): void {
    const rock = this.shown;
    forBox(this.looseIn, this.samples.across, k => {
      if (rock && this.laid[k]) rock[4 * k] = this.own[k];
      this.laid[k] = 0;
    });
    if (rock) this.box = boxOf(this.box, this.looseIn);
    this.looseIn = null;
  }

  /** The preview sets the loose ground of sample `k` to `m` m: in the rock the GPU holds, the ground's own kept first. */
  private layLoose(k: number, m: number): void {
    const rock = this.shown;
    if (rock && !this.laid[k]) this.own[k] = rock[4 * k];
    this.laid[k] = 1; this.loose[k] = m;
    if (rock) rock[4 * k] = half(m);
  }

  /** In the rock the GPU holds (`shown`), anew from the ground's own, the loose ground of the samples of box `box`
   * the preview sets, the ground's own there kept; only in the rows of samples `rows` [from, to) where given. */
  private overlay(box: Box, rows?: [number, number]): void {
    const rock = this.shown!, [x0, y0, w, h] = box, from = rows ? Math.max(rows[0], y0) : y0, to = rows ? Math.min(rows[1], y0 + h) : y0 + h;
    forBox([x0, from, w, to - from], this.samples.across, k => {
      if (!this.laid[k]) return;
      this.own[k] = rock[4 * k];
      rock[4 * k] = half(this.loose[k]);
    });
  }

  /** Of each square of a map `W` x `H`, the mean of its samples' shares of coarse and fine grain as the rock draws
   * them; before the rock came, the cells' own (`coarse`, `fine`: no shift). */
  *grainShift(W: number, H: number, coarse: Float32Array, fine: Float32Array): Steps<{ coarse: Float32Array; fine: Float32Array }> {
    const r = this.tiles.rock, s = this.samples;
    if (!r) return { coarse, fine };
    const per = s.across / W, plane = 2 * 4 * s.across * s.down;
    // The squares of the samples' rows [from, to) summed anew: all of them where the rock came whole, else those of the
    // rows a build laid anew.
    let rows = this.grainRows;
    if (this.grainOf?.version !== this.tiles.rockVersion) { this.grainOf = { version: this.tiles.rockVersion, coarse: new Float32Array(W * H), fine: new Float32Array(W * H) }; rows = [0, s.down]; }
    this.grainRows = null;
    const out = this.grainOf;
    if (!rows) return out;
    const y0 = Math.floor(Math.floor(rows[0] / per) * per), y1 = Math.min(Math.ceil(Math.ceil(rows[1] / per) * per), s.down);
    out.coarse.fill(0, Math.floor(y0 / per) * W, Math.ceil(y1 / per) * W);
    out.fine.fill(0, Math.floor(y0 / per) * W, Math.ceil(y1 / per) * W);
    for (let y = y0; y < y1; y++) for (let x = 0; x < s.across; x++) {
      const i = Math.floor(y / per) * W + Math.floor(x / per), t = plane + 4 * (y * s.across + x);
      out.coarse[i] += unhalf(r[t]) / (per * per);
      out.fine[i] += unhalf(r[t + 1]) / (per * per);
      if (x === s.across - 1 && y % GRAIN_ROWS_A_STEP === GRAIN_ROWS_A_STEP - 1) yield 1;
    }
    return out;
  }

  /** The rock's texture on `gpu`, sent where it is new or a build or the preview changed it. */
  texture(gpu: Gpu): Texture {
    const s = this.samples;
    this.tex ??= gpu.texture('land', s.across, s.down, 'rgba16float', ROCK_PLANES);
    if (this.at !== this.tiles.rockVersion) {
      // (A new rock holds the ground's own everywhere: the preview is set in it anew.)
      const r = this.tiles.rock;
      this.shown = r;
      if (r && this.looseIn) this.overlay(this.looseIn);
      gpu.write(this.tex, this.shown ?? Uint16Array.from({ length: 4 * ROCK_PLANES * s.across * s.down }, (_, i) => (i % 4 || i >= 4 * s.across * s.down ? 0 : half(NO_ROCK_YET_M))));
      this.at = this.tiles.rockVersion;
      this.box = this.laidRows = null;
      this.written++;
    }
    if (this.laidRows && this.shown) {
      const [from, to] = this.laidRows;
      for (let p = 0; p < ROCK_PLANES; p++) {
        const start = 4 * s.across * (p * s.down + from), end = start + 4 * s.across * (to - from);
        gpu.writeBox(this.tex, this.shown.subarray(start, end), [0, from, s.across, to - from], 0, p);
      }
      this.laidRows = null;
      this.written++;
    }
    if (this.box && this.shown) {
      const [x, y, w, h] = this.box, packed = new Uint16Array(4 * w * h);
      for (let row = 0; row < h; row++) {
        const start = 4 * ((y + row) * s.across + x);
        packed.set(this.shown.subarray(start, start + 4 * w), 4 * row * w);
      }
      gpu.writeBox(this.tex, packed, this.box, 0, 0);
      this.box = null;
      this.written++;
    }
    return this.tex;
  }

  stop(gpu: Gpu): void {
    if (this.tex) gpu.drop(this.tex);
  }
}
