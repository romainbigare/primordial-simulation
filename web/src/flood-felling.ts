// The trees a flood's course breaks as its front passes (shaders/lib/felled.wgsl): of each sample of a box the force the
// course's water has pressed the stems there with so far (the frame's `force`: the core's records, which its force law
// reads when the course is laid, `World::press`), and the share of the trees' crowns over the sample that still stand.
// A stem breaks where min(push, H² rush) passes the most it bears (the core's `edit::reach` over `edit::bound`, which
// the tape carries of each group of a kind: canopy.ts `Trees`), so the trees go down where the core will lay them down.
import type { CourseFrame } from './flood-course';
import type { Kinds, Trees } from './canopy';
import type { SampleBox } from './flood-state';
import { Draw, Gpu, Texture, Uniforms } from './gpu';

/** Numbers a sample holds in the texture (lib/felled.wgsl `felling_tex`): push, rush, the way the water ran (radians from
 * east towards south) and the share of the trees' crowns over it that stand. */
export const FELLING_NUMBERS = 4;

/** Whether a flood that pressed a stem `height` m tall with `push` (m⁴/s²) and `rush` (m²/s²) at most breaks it, where it
 * bears `bound` m⁴/s² (the core's `edit::reach` over `edit::bound`; lib/felled.wgsl `stem_breaks`). */
const stemBreaks = (push: number, rush: number, height: number, bound: number) => Math.min(push, height * height * rush) > bound;

/** The share of the crowns of the trees `t` of a square that a flood that pressed them with `push` and `rush` leaves
 * standing (1 where it holds none). */
function uprightOf(t: Trees, push: number, rush: number): number {
  let all = 0, stand = 0;
  t.covers.forEach((c, g) => { all += c; if (!stemBreaks(push, rush, t.height[g], t.bound[g])) stand += c; });
  return all > 0 ? stand / all : 1;
}

/** Of each sample of box `box` (samples `side` m apart) the force of frame `f` (none where its box does not hold it) and
 * the share of the trees' crowns over it that stand, its squares' blended between their centres as the GPU blends the
 * field (`cover`'s squares `squareM` m wide: paint.ts `canopyAt`): `FELLING_NUMBERS` a sample, into `out`. */
export function fellingOf(f: CourseFrame, cover: Kinds | null, squareM: number, box: SampleBox, side: number, out: Float32Array): void {
  const [x0, y0, w, h] = box;
  out.fill(0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = FELLING_NUMBERS * (y * w + x), fx = x0 + x - f.first[0], fy = y0 + y - f.first[1];
    out[o + 3] = 1;
    if (fx < 0 || fy < 0 || fx >= f.w || fy >= f.h) continue;
    const j = 4 * (fy * f.w + fx), push = f.force[j], rush = f.force[j + 1];
    out[o] = push; out[o + 1] = rush; out[o + 2] = Math.atan2(f.force[j + 3], f.force[j + 2]);
    if (!cover || push <= 0) continue;
    const sx = Math.min(Math.max(((x0 + x + 0.5) * side) / squareM - 0.5, 0), cover.w - 1), sy = Math.min(Math.max(((y0 + y + 0.5) * side) / squareM - 0.5, 0), cover.h - 1);
    const qx = Math.floor(sx), qy = Math.floor(sy), ax = sx - qx, ay = sy - qy;
    let stand = 0;
    for (const [dx, dy, wt] of [[0, 0, (1 - ax) * (1 - ay)], [1, 0, ax * (1 - ay)], [0, 1, (1 - ax) * ay], [1, 1, ax * ay]]) {
      stand += wt * uprightOf(cover.trees[Math.min(qy + dy, cover.h - 1) * cover.w + Math.min(qx + dx, cover.w - 1)], push, rush);
    }
    out[o + 3] = stand;
  }
}

/** The uniforms of lib/felled.wgsl (`Felling`), four-wide members. */
const FELLING_VEC4S = 2;
/** The bindings of lib/felled.wgsl: its uniforms and its texture. */
const FELLING_UNIFORM = 37, FELLING_TEXTURE = 38;
/** What a sample of no course holds: no force, every tree standing. */
const NO_FELLING = [0, 0, 0, 1];

/** The trees a flood's course breaks as the draws of the live map read them (land.ts `lawBinds`): set by the flood's
 * layer (flood-live.ts) as the course's frames come, none once it is laid (the map then draws what the core laid). */
export class Felling {
  private now: { box: SampleBox; side: number; data: Float32Array } | null = null;
  private tex: Texture | null = null;
  private due = true;

  /** The force over box `box` of samples `side` m apart (`fellingOf`); null: no course breaks trees. */
  set(box: SampleBox, side: number, data: Float32Array): void { this.now = { box, side, data }; this.due = true; }
  clear(): void { if (this.now) { this.now = null; this.due = true; } }
  /** Whether a course breaks trees now. */
  get on(): boolean { return this.now !== null; }

  /** Its bindings on `gpu`, and whether its texture was sent to the GPU anew (what the draws decided from it changed). */
  binds(gpu: Gpu): { binds: Draw['binds']; sent: boolean } {
    const f = this.now, w = f ? f.box[2] : 1, h = f ? f.box[3] : 1, sent = this.due;
    if (this.tex && (this.tex.w !== w || this.tex.h !== h)) { gpu.drop(this.tex); this.tex = null; }
    this.tex ??= gpu.texture('land', w, h, 'rgba32float');
    if (this.due) { gpu.write(this.tex, f ? f.data : Float32Array.from(NO_FELLING)); this.due = false; }
    const u = new Uniforms(FELLING_VEC4S).vec4(f ? f.box[0] * f.side : 0, f ? f.box[1] * f.side : 0, f?.side ?? 1, f ? 1 : 0).vec4(w, h);
    return { binds: { [FELLING_UNIFORM]: u.buffer, [FELLING_TEXTURE]: this.tex }, sent };
  }

  stop(gpu: Gpu | null): void { if (gpu && this.tex) gpu.drop(this.tex); this.tex = null; this.due = true; }
}
