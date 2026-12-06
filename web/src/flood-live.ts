// The flood on the live layer (live-pass.ts): the moving water of a course (flood-course.ts), drawn over the slow picture at
// every beat from the page's own clock by shaders/moving_flood.wgsl. The two frames of the course the clock stands between
// lie in one texture (the latest over the one before, over the box of the latest, four numbers a sample: depth, velocity
// east and south, arrival), and the program draws the state at their share: amounts blend as numbers, and the waterline is
// worked out from the blended numbers against the map's own ground at every pixel, never by blending pixels. The trees of the
// slow picture hide it where they stand in front (lib/trees_read.wgsl); over open liquid it is the silt the flood brings.
import { Draw, Pass, Texture, Uniforms, seenFrom } from './gpu';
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
/** The uniforms of lib/course.wgsl (`Course`), in four-wide members. */
const COURSE_VEC4S = 5;

export class FloodLive implements LiveLayer {
  /** The live map, whose ground the flood stands on (none: nothing is drawn). */
  land: Land | null = null;
  private drawn: { program: string; rect: number[]; binds: Draw['binds'] } | null = null;
  private tex: Texture | null = null;
  /** The frames the texture holds now. */
  private held: [CourseFrame, CourseFrame] | null = null;

  constructor(private course: FloodCourse) {}

  prepare(f: LiveFrame): void {
    const { gpu, ox, oy, s, d, w: W, h: H, map } = f, now = performance.now();
    this.drawn = null;
    this.course.tick(now);
    const view = this.course.view(now);
    if (!view || f.layerView || !this.land) return;
    const ground = this.land.lawBinds(gpu);
    if (!ground) return;
    const mpp = map.cellM / (s * d), program = seenFrom(gpu, 'moving_flood', mpp, f.waiting);
    if (!program) return;
    const { to } = view, side = this.land.sampleM, tex = this.texture(gpu, view.from, to);
    const left = Math.round(ox * d), top = oy * d, px = (m: number) => m / mpp;
    // The box of the latest frame in the target's pixels, and of it the part the target shows.
    const margin = REACH_SAMPLES * side;
    const x0 = Math.floor(Math.max(left + px(to.first[0] * side - margin), 0)), y0 = Math.floor(Math.max(top + px(to.first[1] * side - margin), 0));
    const x1 = Math.ceil(Math.min(left + px((to.first[0] + to.w) * side + margin), W * d)), y1 = Math.ceil(Math.min(top + px((to.first[1] + to.h) * side + margin), H * d));
    if (x1 <= x0 || y1 <= y0) return;
    const frame = pixelsOf(left, top, mpp, mpp);
    const u = new Uniforms(COURSE_VEC4S).vec4(to.first[0] * side, to.first[1] * side, side, view.share).vec4(to.w, to.h, view.time, 0)
      .vec4(...frame.slice(0, 4)).vec4(frame[4], frame[5], 0, 0).vec4(SHADE_STRENGTH, view.stands, 0, 0);
    this.drawn = { program, rect: [x0, y0, x1 - x0, y1 - y0], binds: { ...ground, 33: u.buffer, 34: tex, ...f.depth } };
  }

  draw(p: Pass): void {
    if (this.drawn) p.draw(this.drawn.program, { rect: this.drawn.rect, binds: this.drawn.binds }, true);
  }

  moving(): number | null { return this.course.active() ? 1000 / FLOOD_FPS : null; }

  /** The texture of the frames `from` and `to`: the latest laid over its own box, the frame before under it over the same box
   * (a sample it does not hold is dry); made again where the pair changed. */
  private texture(gpu: LiveFrame['gpu'], from: CourseFrame, to: CourseFrame): Texture {
    const held = this.held;
    if (this.tex && held && held[0] === from && held[1] === to) return this.tex;
    if (!this.tex || this.tex.w !== to.w || this.tex.h !== 2 * to.h) {
      if (this.tex) gpu.drop(this.tex);
      this.tex = gpu.texture('flood', to.w, 2 * to.h, 'rgba32float');
    }
    const data = new Float32Array(4 * to.w * 2 * to.h);
    for (let i = 3; i < data.length; i += 4) data[i] = -1;
    data.set(to.data, 0);
    // (The frame before lies under it, shifted to the latest's box: the box only grows.)
    const dx = from.first[0] - to.first[0], dy = from.first[1] - to.first[1], under = 4 * to.w * to.h;
    for (let y = 0; y < from.h; y++) {
      for (let x = 0; x < from.w; x++) {
        const tx = x + dx, ty = y + dy;
        if (tx < 0 || ty < 0 || tx >= to.w || ty >= to.h) continue;
        data.set(from.data.subarray(4 * (y * from.w + x), 4 * (y * from.w + x) + 4), under + 4 * (ty * to.w + tx));
      }
    }
    gpu.write(this.tex, data);
    this.held = [from, to];
    return this.tex;
  }
}
