// The share of the tall plants a flood's course has taken, of each sample of its box (the frame's `fallen`, the core's),
// as the draws of the live map read it (shaders/lib/fallen.wgsl, land.ts `lawBinds`): set by the flood's layer
// (flood-live.ts) as the course's frames come, none once it is laid (the map then draws what the core laid).
import { half } from './canopy';
import type { SampleBox } from './flood-state';
import { Draw, Gpu, Texture, Uniforms } from './gpu';
import { BIND } from './layout';

/** The uniforms of lib/fallen.wgsl (`Fallen`), four-wide members. */
const FALLEN_VEC4S = 2;

export class Fallen {
  private now: { box: SampleBox; side: number; data: Uint16Array } | null = null;
  private tex: Texture | null = null;
  private due = true;

  /** The shares `share` of box `box` of samples `side` m apart. */
  set(share: Float32Array, box: SampleBox, side: number): void {
    const data = new Uint16Array(box[2] * box[3]);
    share.forEach((v, i) => { data[i] = half(v); });
    this.now = { box, side, data };
    this.due = true;
  }
  clear(): void { if (this.now) { this.now = null; this.due = true; } }
  /** Whether a course takes trees now. */
  get on(): boolean { return this.now !== null; }

  /** Its bindings on `gpu`, and whether its texture was sent to the GPU anew (what the draws decided from it changed). */
  binds(gpu: Gpu): { binds: Draw['binds']; sent: boolean } {
    const f = this.now, w = f ? f.box[2] : 1, h = f ? f.box[3] : 1, sent = this.due;
    if (this.tex && (this.tex.w !== w || this.tex.h !== h)) { gpu.drop(this.tex); this.tex = null; }
    this.tex ??= gpu.texture('land', w, h, 'r16float');
    if (this.due) { gpu.write(this.tex, f ? f.data : new Uint16Array(1)); this.due = false; }
    const u = new Uniforms(FALLEN_VEC4S).vec4(f ? f.box[0] * f.side : 0, f ? f.box[1] * f.side : 0, f?.side ?? 1, f ? 1 : 0).vec4(w, h);
    return { binds: { [BIND.fallen]: u.buffer, [BIND.fallenTex]: this.tex }, sent };
  }

  stop(gpu: Gpu | null): void { if (gpu && this.tex) gpu.drop(this.tex); this.tex = null; this.due = true; }
}
