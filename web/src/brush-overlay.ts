// The effects of god mode drawn by the GPU over the map (the brush's fire, the meteor shower, the storm, the waves): one
// canvas and one GPU context for all of them, in a canvas of its own before the map's, hidden and not drawn while no
// effect shows. A phone allows few contexts, so the effects share this one; each is a `BrushEffect` that draws its
// program into the frame this makes. The canvas and the GPU are made when the first effect shows.
import { Gpu, HeldGpu, Pass, Texture, notMade, openGpu } from './gpu';
import type { GroundWindow } from './map';
import { BrushFire, type BrushFireSpec } from './brush-fire';
import { BrushBlow, type BlowSpec } from './brush-blow';
import { BrushMeteor, type MeteorSpec } from './brush-meteor';
import { BrushStorm, type StormSpec } from './brush-storm';
import { BrushWave, type SeaMask } from './brush-wave';
import type { WaveSpec } from './god-wave';

/** The effects draw at no more pixels a css pixel than this (a phone's screen has more than it needs). */
const MOST_DPR = 2;
/** A whole multiple of this many m is the origin of a draw (shaders/lib/draw.wgsl `pix_origin`). */
const ORIGIN_M = 1024;
/** The texels of the ground window the effects read across the view (`Map.groundWindow`). */
const GROUND_TEXELS = 256;
/** The time an effect is drawn at wraps round after this many seconds (a float keeps its steps fine). */
export const TIME_WRAP_S = 600;

/** Where the map stands as the page draws it: its corner (`ox`, `oy`, css px), the css px a square takes (`s`) and the m it
 * takes (`squareM`), the time (`now`, performance.now, ms), and the part of the ground in view the world holds
 * (`groundOf`, `Map.groundWindow`). */
export interface BrushView {
  ox: number; oy: number; s: number; squareM: number; now: number;
  groundOf(rect: [number, number, number, number], n: number): GroundWindow | null;
}

/** The effects' copy of the ground window (`Map.groundWindow`, read by lib/ground_window.wgsl): a 1 x 1 texture where there
 * is none, written again when the window is another. */
class GroundCopy {
  private tex: Texture | null = null;
  private from: GroundWindow | null = null;
  texture(gpu: HeldGpu, fine: GroundWindow | null): Texture {
    if (this.tex && this.from === fine) return this.tex;
    const n = fine ? fine.n : 1;
    if (!this.tex || this.tex.w !== n) {
      if (this.tex) gpu.drop(this.tex);
      this.tex = gpu.texture('ground', n, n, 'rgba8unorm');
    }
    gpu.write(this.tex, fine ? fine.data : new Uint8Array(4));
    this.from = fine;
    return this.tex;
  }
}

/** One frame of the effects' canvas: its pixels (`W` x `H`, `dpr` a css px), the m a pixel takes (`mpp`), the world's point
 * under its first pixel (`corner`, m) and the origin the draws count from (`origin`, m: a multiple of `ORIGIN_M`, so
 * the floats of a draw stay small). */
export class BrushFrame {
  readonly mpp: number;
  readonly corner: [number, number];
  readonly origin: [number, number];
  private fine: GroundWindow | null | undefined;
  private texture: Texture | null = null;

  constructor(readonly gpu: HeldGpu, private ground: GroundCopy, private view: BrushView, readonly W: number, readonly H: number, readonly dpr: number) {
    this.mpp = view.squareM / (view.s * dpr);
    this.corner = [(-view.ox / view.s) * view.squareM, (-view.oy / view.s) * view.squareM];
    this.origin = [Math.floor(this.corner[0] / ORIGIN_M) * ORIGIN_M, Math.floor(this.corner[1] / ORIGIN_M) * ORIGIN_M];
  }

  get now(): number { return this.view.now; }
  get squareM(): number { return this.view.squareM; }

  /** The place `p` (m from the map's corner) as a draw reads it, m from the origin. */
  at(p: [number, number]): [number, number] { return [p[0] - this.origin[0], p[1] - this.origin[1]]; }

  /** The ground window across the canvas, as lib/ground_window.wgsl reads it: its texture and its rect (m; all 0 where
   * there is none). */
  groundWindow(): { texture: Texture; rect: number[] } {
    if (this.fine === undefined) {
      this.fine = this.view.groundOf([this.corner[0], this.corner[1], this.W * this.mpp, this.H * this.mpp], GROUND_TEXELS);
      this.texture = this.ground.texture(this.gpu, this.fine);
    }
    return { texture: this.texture!, rect: this.fine ? this.fine.rect : [0, 0, 0, 0] };
  }
}

/** An effect over the map, drawn from its `spec` (what god mode says it shows). */
export interface BrushEffect<S> {
  /** The programs it draws with (web/shaders/<name>.wgsl). */
  programs: string[];
  /** Whether `spec` shows anything. */
  shows(spec: S): boolean;
  /** Draw into textures of its own first (before the canvas's pass). */
  prepare?(f: BrushFrame, spec: S): void;
  /** Draw into the canvas's pass. */
  draw(pass: Pass, f: BrushFrame, spec: S): void;
}

/** What god mode shows over the map at one frame (null: none of that effect). */
export interface BrushSpecs { fire: BrushFireSpec | null; storm: StormSpec | null; meteor: MeteorSpec | null; wave: WaveSpec | null; blow: BlowSpec | null }

/** An effect with its spec of the frame, its types left out. */
interface Layer { programs: string[]; prepare(f: BrushFrame): void; draw(pass: Pass, f: BrushFrame): void }
/** The layer of `effect` for `spec` (null where none shows). */
function layerOf<S>(effect: BrushEffect<S>, spec: S | null): Layer | null {
  if (spec === null || !effect.shows(spec)) return null;
  return { programs: effect.programs, prepare: f => effect.prepare?.(f, spec), draw: (pass, f) => effect.draw(pass, f, spec) };
}

export class BrushOverlay {
  private canvas: HTMLCanvasElement | null = null;
  private gpu: HeldGpu | null = null;
  private ground = new GroundCopy();
  private opened = false;
  private fire = new BrushFire();
  private storm = new BrushStorm();
  private meteor = new BrushMeteor();
  private blow = new BrushBlow();
  private wave: BrushWave;

  /** `over`: the canvas the map is drawn under; the effects' canvas stands before it. `mask`: the sea's squares of the
   * world (the waves' shore). */
  constructor(private over: HTMLCanvasElement, mask: () => SeaMask | null) { this.wave = new BrushWave(mask); }

  /** Draw the effects `specs` on the map as `view` has it. Returns whether all are drawn (false: a program is still being
   * made, and the caller asks again). */
  show(view: BrushView, specs: BrushSpecs | null): boolean {
    // (Later effects stand over earlier ones.)
    const layers = (specs ? [layerOf(this.fire, specs.fire), layerOf(this.storm, specs.storm), layerOf(this.meteor, specs.meteor), layerOf(this.wave, specs.wave), layerOf(this.blow, specs.blow)] : []).filter((l): l is Layer => l !== null);
    if (!layers.length) { this.hide(); return true; }
    if (!this.opened) this.open();
    const gpu = this.gpu, cv = this.canvas;
    if (!gpu || !cv) return true;
    const ready = layers.filter(l => notMade(gpu as Gpu, l.programs).length === 0);
    if (!ready.length) return false;
    const dpr = Math.min(window.devicePixelRatio || 1, MOST_DPR), W = Math.round(this.over.clientWidth * dpr), H = Math.round(this.over.clientHeight * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    cv.style.display = '';
    const f = new BrushFrame(gpu, this.ground, view, W, H, dpr);
    gpu.begin();
    for (const l of ready) l.prepare(f);
    const pass = gpu.pass(null, [0, 0, 0, 0]);
    for (const l of ready) l.draw(pass, f);
    pass.end();
    gpu.submit();
    return ready.length === layers.length;
  }

  /** No effect: the canvas hides. */
  hide(): void { if (this.canvas) this.canvas.style.display = 'none'; }

  /** Make the canvas and open the GPU on it, once; the effects make their textures. */
  private open(): void {
    this.opened = true;
    const c = document.createElement('canvas');
    c.className = 'gpu';
    c.style.display = 'none';
    this.over.before(c);
    this.canvas = c;
    // (After a lost context the effects' textures are filled again.)
    this.gpu = openGpu(c, () => { if (this.gpu) { this.wave.restored(this.gpu); this.blow.restored(this.gpu); } }, true);
    if (!this.gpu) { c.remove(); this.canvas = null; return; }
    this.wave.open(this.gpu);
    this.blow.open(this.gpu);
  }
}
