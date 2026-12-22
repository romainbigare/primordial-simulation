// The effects of god mode drawn by the GPU over the map (the brush's fire, the meteor shower, the storm, the waves): one
// canvas and one GPU context for all of them, in a canvas of its own before the map's, hidden and not drawn while no
// effect shows. A phone allows few contexts, so the effects share this one; each is a `BrushEffect` that draws its
// program into the frame this makes. The canvas and GPU are made when an effect is prepared or first shows.
import { Gpu, HeldGpu, Pass, Texture, notMade, openGpu, type Fence } from './gpu';
import type { GroundWindow } from './map';
import { BrushFire, type BrushFireSpec } from './brush-fire';
import { BrushBlow, type BlowSpec } from './brush-blow';
import { BrushMeteor, type MeteorSpec } from './brush-meteor';
import { BrushStorm, type StormSpec } from './brush-storm';
import { BrushWave, type SeaMask } from './brush-wave';
import type { WaveSpec } from './god-wave';
import { inFrame, spend } from './cost';
import { EffectsPace } from './effects-pace';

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

  constructor(readonly gpu: HeldGpu, private ground: GroundCopy, private view: BrushView, readonly W: number, readonly H: number, readonly dpr: number, readonly quality: number) {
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
  const name = `effect ${effect.programs[0]}`;
  return { programs: effect.programs, prepare: f => inFrame(name, () => effect.prepare?.(f, spec)), draw: (pass, f) => inFrame(name, () => effect.draw(pass, f, spec)) };
}

export class BrushOverlay {
  private canvas: HTMLCanvasElement | null = null;
  private gpu: HeldGpu | null = null;
  private fence: Fence | null = null;
  private drawn: Pick<BrushView, 'ox' | 'oy' | 's'> | null = null;
  private pace = new EffectsPace();
  private ground = new GroundCopy();
  private opened = false;
  /** Programs requested by tool selection, including after context restoration. */
  private requested: string[] = [];
  private fire = new BrushFire();
  private storm = new BrushStorm();
  private meteor = new BrushMeteor();
  private blow = new BrushBlow();
  private wave: BrushWave;

  /** `over`: the canvas the map is drawn under; the effects' canvas stands before it. `mask`: the sea's squares of the
   * world (the waves' shore). */
  constructor(private over: HTMLCanvasElement, mask: () => SeaMask | null, private redraw: () => void) { this.wave = new BrushWave(mask); }

  /** Compile the selected effect before the stroke. Load only its own textures. */
  warm(kind: 'shower' | 'waves'): void {
    this.requested = (kind === 'waves' ? this.wave : this.meteor).programs;
    if (!this.opened) this.open();
    if (!this.gpu || this.gpu.lost()) return;
    notMade(this.gpu, this.requested);
    if (kind === 'waves') this.wave.open(this.gpu);
  }

  /** Draw the effects `specs` on the map as `view` has it. Returns whether all are drawn (false while programs or a previous draw are pending). */
  show(view: BrushView, specs: BrushSpecs | null): boolean {
    // (Later effects stand over earlier ones.)
    const layers = (specs ? [layerOf(this.fire, specs.fire), layerOf(this.storm, specs.storm), layerOf(this.meteor, specs.meteor), layerOf(this.wave, specs.wave), layerOf(this.blow, specs.blow)] : []).filter((l): l is Layer => l !== null);
    // (The canvas is another target of the card: the programs made so far are drawn into it once, as on the map, while it
    // is hidden and before a frame's clearing pass.)
    if (!layers.length) { this.hide(); this.gpu?.warmCanvas(); return true; }
    if (!this.opened) this.open();
    const gpu = this.gpu, cv = this.canvas;
    if (!gpu || !cv) return true;
    gpu.tick();
    if (gpu.lost()) { this.fence = null; this.hide(); return true; }
    if (specs?.wave) this.wave.open(gpu);
    if (specs?.blow && this.blow.shows(specs.blow)) this.blow.open(gpu);
    const dpr = Math.min(window.devicePixelRatio || 1, MOST_DPR), W = Math.round(this.over.clientWidth * dpr), H = Math.round(this.over.clientHeight * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; this.hide(); }
    if (this.fence && !this.fence.landed()) {
      // Keep the last complete picture registered with the map during a pan, pinch or shake.
      if (this.drawn) {
        const scale = view.s / this.drawn.s;
        cv.style.transform = `translate(${view.ox - scale * this.drawn.ox}px, ${view.oy - scale * this.drawn.oy}px) scale(${scale})`;
      }
      spend('effects skipped', 1);
      return false;
    }
    if (this.fence) {
      const age = this.fence.ms();
      spend('fence brush effects ms', age);
      spend('fence brush effects n', 1);
      this.pace.landed(age);
    }
    this.fence = null;
    const ready = layers.filter(l => notMade(gpu as Gpu, l.programs).length === 0);
    if (!ready.length) return false;
    cv.style.transform = '';
    this.drawn = { ox: view.ox, oy: view.oy, s: view.s };
    cv.style.display = '';
    const f = new BrushFrame(gpu, this.ground, view, W, H, dpr, this.pace.quality);
    gpu.begin();
    this.fence = gpu.sample('brush effects', () => {
      for (const l of ready) l.prepare(f);
      gpu.warmCanvas();
      const pass = gpu.pass(null, [0, 0, 0, 0]);
      for (const l of ready) l.draw(pass, f);
      pass.end();
      return gpu.submit();
    });
    spend('effects submitted', 1);
    return ready.length === layers.length;
  }

  /** No effect: the canvas hides. */
  hide(): void { if (this.canvas) this.canvas.style.display = 'none'; }

  /** Make the canvas and open the GPU on it, once. */
  private open(): void {
    this.opened = true;
    const c = document.createElement('canvas');
    c.className = 'gpu';
    c.style.transformOrigin = '0 0';
    c.style.display = 'none';
    this.over.before(c);
    this.canvas = c;
    // (After a lost context the effects' textures are filled again.)
    c.addEventListener('webglcontextlost', () => { this.fence = null; this.hide(); });
    this.gpu = openGpu(c, () => {
      if (!this.gpu) return;
      this.wave.restored(this.gpu);
      this.blow.restored(this.gpu);
      notMade(this.gpu, this.requested);
      this.redraw();
    }, true);
    if (!this.gpu) { c.remove(); this.canvas = null; return; }
  }
}
