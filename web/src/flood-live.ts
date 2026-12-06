// The flood on the live layer (live-pass.ts): the moving water of a course (flood-course.ts), drawn over the slow picture at
// every beat from the page's own clock by shaders/moving_flood.wgsl. The two frames of the course the clock stands between
// are blended as numbers here, over the box of the latest (four numbers a sample: depth, velocity east and south, arrival),
// and the program works the waterline out from the blended numbers against the map's own ground at every pixel, never by
// blending pixels. Beside them lies the height of the ground at each sample's centre, drawn once for a box
// (shaders/flood_base.wgsl). The trees of the slow picture hide the flood where they stand in front
// (lib/trees_read.wgsl); over open liquid it is the silt the flood brings.
import { Draw, Pass, Texture, Uniforms, notMade, seenFrom } from './gpu';
import { frameOf as pixelsOf } from './field-window';
import type { Land } from './land';
import type { LiveFrame, LiveLayer } from './live-pass';
import type { CourseFrame, FloodCourse } from './flood-course';

/** The beats a second while a flood is on the screen. */
export const FLOOD_FPS = 15;
/** How strongly the shade of the trees' plants darkens the water under them, 0..1 (lib/live_depth.wgsl). */
const SHADE_STRENGTH = 0.5;
/** The drawn rectangle reaches this many samples past the box of the frame: the wet samples' reach, a B-spline's width. */
const REACH_SAMPLES = 2.5;
/** The uniforms of lib/course.wgsl (`Course`), in four-wide members, and the numbers a sample of a frame holds. */
const COURSE_VEC4S = 5, SAMPLE_NUMBERS = 4;

export class FloodLive implements LiveLayer {
  /** The live map, whose ground the flood stands on (none: nothing is drawn). */
  land: Land | null = null;
  private drawn: { program: string; rect: number[]; binds: Draw['binds'] } | null = null;
  /** The blended frame's texture, the ground's under the box, and the box the ground was drawn for (first column and row,
   * width, height: '' none). */
  private tex: Texture | null = null;
  private ground: Texture | null = null;
  private box = '';
  private numbers = new Float32Array(0);

  constructor(private course: FloodCourse) {}

  prepare(f: LiveFrame): void {
    const { gpu, ox, oy, s, d, w: W, h: H, map } = f, now = performance.now();
    this.drawn = null;
    const view = this.course.view(now);
    if (!view || f.layerView || !this.land) return;
    const ground = this.land.lawBinds(gpu);
    const missing = notMade(gpu, ['flood_base']);
    if (missing.length) f.waiting.push(...missing);
    const mpp = map.cellM / (s * d), program = seenFrom(gpu, 'moving_flood', mpp, f.waiting);
    if (!ground || missing.length || !program) return;
    const { to } = view, side = this.land.sampleM;
    const left = Math.round(ox * d), top = oy * d, px = (m: number) => m / mpp;
    // The box of the latest frame in the target's pixels, and of it the part the target shows.
    const margin = REACH_SAMPLES * side;
    const x0 = Math.floor(Math.max(left + px(to.first[0] * side - margin), 0)), y0 = Math.floor(Math.max(top + px(to.first[1] * side - margin), 0));
    const x1 = Math.ceil(Math.min(left + px((to.first[0] + to.w) * side + margin), W * d)), y1 = Math.ceil(Math.min(top + px((to.first[1] + to.h) * side + margin), H * d));
    if (x1 <= x0 || y1 <= y0) return;
    const frame = pixelsOf(left, top, mpp, mpp);
    const u = new Uniforms(COURSE_VEC4S).vec4(to.first[0] * side, to.first[1] * side, side, 0).vec4(to.w, to.h, view.time, 0)
      .vec4(...frame.slice(0, 4)).vec4(frame[4], frame[5], 0, 0).vec4(SHADE_STRENGTH, view.stands, 0, 0);
    const textures = this.textures(gpu, view.from, to, view.share, { ...ground, 33: u.buffer });
    this.drawn = { program, rect: [x0, y0, x1 - x0, y1 - y0], binds: { ...ground, 33: u.buffer, 34: textures[0], 35: textures[1], ...f.depth } };
  }

  draw(p: Pass): void {
    if (this.drawn) p.draw(this.drawn.program, { rect: this.drawn.rect, binds: this.drawn.binds }, true);
  }

  moving(): number | null { return this.course.active() ? 1000 / FLOOD_FPS : null; }

  beat(): void { this.course.tick(performance.now()); }

  /** The textures of the state `share` of the way from frame `from` to frame `to`: its numbers (blended here, over the box of
   * `to`, which holds the box of `from`) and the ground under the box (drawn anew where the box changed, with `binds`). */
  private textures(gpu: LiveFrame['gpu'], from: CourseFrame, to: CourseFrame, share: number, binds: Draw['binds']): [Texture, Texture] {
    const size = SAMPLE_NUMBERS * to.w * to.h, key = `${to.first[0]},${to.first[1]},${to.w},${to.h}`;
    if (!this.tex || this.tex.w !== to.w || this.tex.h !== to.h) {
      if (this.tex) gpu.drop(this.tex);
      if (this.ground) gpu.drop(this.ground);
      this.tex = gpu.texture('flood', to.w, to.h, 'rgba32float');
      this.ground = gpu.texture('flood', to.w, to.h, 'rgba32float', 1, 1, true);
      this.box = '';
    }
    if (this.numbers.length !== size) this.numbers = new Float32Array(size);
    blend(this.numbers, from, to, share);
    gpu.write(this.tex, this.numbers);
    if (this.box !== key) {
      const p = gpu.pass(this.ground);
      p.draw('flood_base', { rect: [0, 0, to.w, to.h], binds }, false);
      p.end();
      this.box = key;
    }
    return [this.tex, this.ground!];
  }
}

/** The state `share` of the way from frame `from` to frame `to` into `out`, over the box of `to` (a sample `from` does not
 * hold is dry in it): the depth blended; the current and the arrival of a sample dry in one frame are the other's whole, so
 * a current that comes does not slow to none on the way in. */
function blend(out: Float32Array, from: CourseFrame, to: CourseFrame, share: number): void {
  const dx = from.first[0] - to.first[0], dy = from.first[1] - to.first[1];
  for (let y = 0; y < to.h; y++) {
    for (let x = 0; x < to.w; x++) {
      const i = SAMPLE_NUMBERS * (y * to.w + x), fx = x - dx, fy = y - dy;
      const held = fx >= 0 && fy >= 0 && fx < from.w && fy < from.h, j = SAMPLE_NUMBERS * (fy * from.w + fx);
      const after = to.data[i], before = held ? from.data[j] : 0;
      out[i] = before + share * (after - before);
      const both = before > 0 && after > 0, flows = both ? -1 : after > 0 || !held ? 0 : 1;
      for (let k = 1; k < 3; k++) out[i + k] = flows < 0 ? from.data[j + k] + share * (to.data[i + k] - from.data[j + k]) : flows > 0 ? from.data[j + k] : to.data[i + k];
      out[i + 3] = to.data[i + 3] < 0 && held ? from.data[j + 3] : to.data[i + 3];
    }
  }
}
