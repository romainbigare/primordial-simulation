// The flood on the live layer (live-pass.ts): the moving water of a flood's course (flood-course.ts), drawn over the slow
// picture at every beat from the course's clock by shaders/moving_flood.wgsl. The state between the two frames the clock
// stands between is worked out here as numbers (flood-state.ts: the depth, the current, the time since the liquid came and
// the water's level of each sample), and the program sets the level against the map's own ground at every pixel, so the
// waterline comes from the blended numbers, never from blended pixels. Once the course is laid and the map shows it, the
// water the floods left standing (`Land.standing`, the depth of the course's last frame, falling as the sheet drains) is
// drawn by the same path, still. Over the map's own liquid it draws the silt the course's backwash has carried there so
// far (the frame's `silt`), by the rule the map draws the silt of a flood laid by (lib/flood_ways.wgsl `silt_share`). The
// trees of the slow picture hide the flood where they stand in front (lib/trees_read.wgsl); where they are drawn as the
// cover's field, their crowns hide it by the share of the ground they close, as far as they stand out of it
// (flood-state.ts `canopyOf`). Its textures hold floats read texel by texel (no float target, no filtering of floats),
// which every WebGL2 card reads.
import { Draw, Pass, Texture, Uniforms, seenFrom, type Gpu } from './gpu';
import { frameOf } from './field-window';
import type { Land } from './land';
import type { LiveFrame, LiveLayer } from './live-pass';
import type { CourseView, FloodCourse } from './flood-course';
import type { CoverField } from './canopy';
import { BoxGround, MORE_NUMBERS, SampleBox, STATE_NUMBERS, canopyOf, drawnBox, groundOf, stateOf } from './flood-state';

/** The beats a second while a flood is on the screen. */
export const FLOOD_FPS = 15;
/** How strongly the shade of the trees darkens the water under them, 0..1 (lib/live_depth.wgsl). */
const SHADE_STRENGTH = 0.5;
/** The uniforms of lib/course.wgsl (`Course`), four-wide members. */
const COURSE_VEC4S = 6;
/** The real seconds since a course began wrap at this period, s, so a 32-bit float holds them to a tenth of a ms. */
const REAL_WRAP_S = 3600;
/** The bindings of the flood's uniforms, its state, its ages and canopy, and its silt (lib/course.wgsl). */
const COURSE_UNIFORM = 33, STATE_TEXTURE = 34, MORE_TEXTURE = 35, SILT_TEXTURE = 36;

export class FloodLive implements LiveLayer {
  /** The live map, whose ground the flood stands on (none: nothing is drawn). */
  land: Land | null = null;
  private drawn: { program: string; rect: number[]; binds: Draw['binds'] } | null = null;
  /** The ground under the box drawn, and the version of the tiles it was read from (`GroundTiles.liquidVersion`). */
  private ground: BoxGround | null = null;
  private groundAt = -1;
  /** The trees' canopy over the box drawn (flood-state.ts `canopyOf`), and the box and the field it was read from. */
  private canopy: { box: string; field: CoverField | null; over: Float32Array } | null = null;
  /** The state's textures and their data, of the size of the box. */
  private state: Texture | null = null;
  private more: Texture | null = null;
  private silt: Texture | null = null;
  private stateData = new Float32Array(0);
  private moreData = new Uint16Array(0);
  private siltData = new Uint16Array(0);
  /** What the state's textures hold now (null: to be written). */
  private written: { view: CourseView; ground: BoxGround; canopy: Float32Array } | null = null;

  /** `field`: the cover's field of the frame shown (none: no cover is drawn). */
  constructor(private course: FloodCourse, private field: () => CoverField | null) {}

  prepare(f: LiveFrame): void {
    const { gpu, ox, oy, s, d, w: W, h: H, map } = f, now = performance.now();
    this.drawn = null;
    const land = this.land, view = this.course.view(now) ?? this.standingView(now);
    if (!view || f.layerView || !land) return;
    const laws = land.lawBinds(gpu), mpp = map.cellM / (s * d), program = seenFrom(gpu, 'moving_flood', mpp, f.waiting);
    if (!laws || !program) return;
    const side = land.sampleM, box = drawnBox(view.to, land.samples.across, land.samples.down), g = this.groundFor(land, box, side);
    const left = Math.round(ox * d), top = oy * d, px = (m: number) => m / mpp;
    const x0 = Math.floor(Math.max(left + px(box[0] * side), 0)), y0 = Math.floor(Math.max(top + px(box[1] * side), 0));
    const x1 = Math.ceil(Math.min(left + px((box[0] + box[2]) * side), W * d)), y1 = Math.ceil(Math.min(top + px((box[1] + box[3]) * side), H * d));
    if (x1 <= x0 || y1 <= y0) return;
    const [state, more, silt] = this.textures(gpu, box), was = this.written, canopy = this.canopyFor(map.cellM, box, side);
    if (!was || was.ground !== g || was.canopy !== canopy || was.view.from !== view.from || was.view.to !== view.to || was.view.share !== view.share || was.view.time !== view.time) {
      stateOf(view.from, view.to, view.share, view.time, g, canopy, land.samples.across, this.stateData, this.moreData, this.siltData);
      gpu.write(state, this.stateData);
      gpu.write(more, this.moreData);
      gpu.write(silt, this.siltData);
      this.written = { view, ground: g, canopy };
    }
    const frame = frameOf(left, top, mpp, mpp);
    const u = new Uniforms(COURSE_VEC4S).vec4(box[0] * side, box[1] * side, side).vec4(box[2], box[3], view.time)
      .vec4(...frame.slice(0, 4)).vec4(frame[4], frame[5]).vec4(SHADE_STRENGTH).vec4(view.realS % REAL_WRAP_S, view.pace);
    this.drawn = { program, rect: [x0, y0, x1 - x0, y1 - y0], binds: { ...laws, [COURSE_UNIFORM]: u.buffer, [STATE_TEXTURE]: state, [MORE_TEXTURE]: more, [SILT_TEXTURE]: silt, ...f.depth } };
  }

  draw(p: Pass): void {
    if (this.drawn) p.draw(this.drawn.program, { rect: this.drawn.rect, binds: this.drawn.binds }, true);
  }

  moving(): number | null { return this.course.active() ? 1000 / FLOOD_FPS : null; }

  /** A flood is an event the player set going: it moves where the map is drawn at fewer pixels than the screen's too. */
  always(): boolean { return true; }

  beat(): void { this.course.tick(performance.now()); }

  /** The water the floods left standing as the layer draws it at `now` (ms), still (null: none stands). */
  private standingView(now: number): CourseView | null {
    const f = this.land?.standing;
    return f ? { from: f, to: f, share: 1, time: f.time, realS: this.course.real(now), pace: 1 } : null;
  }

  /** The ground under box `box` of samples `side` m apart: read again where the box or the tiles changed, or a tile it needs
   * had not come. */
  private groundFor(land: Land, box: SampleBox, side: number): BoxGround {
    const was = this.ground, version = land.tiles.liquidVersion;
    if (!was || !was.whole || was.box.join() !== box.join() || this.groundAt !== version) {
      this.ground = groundOf(land.tiles, box, side);
      this.groundAt = version;
    }
    return this.ground!;
  }

  /** The trees' canopy over box `box` of samples `side` m apart on squares `squareM` m wide: read again where the box or
   * the field changed. */
  private canopyFor(squareM: number, box: SampleBox, side: number): Float32Array {
    const field = this.field(), was = this.canopy;
    if (!was || was.box !== box.join() || was.field !== field) this.canopy = { box: box.join(), field, over: canopyOf(field, squareM, box, side) };
    return this.canopy!.over;
  }

  /** The state's textures of box `box`'s size (made anew where it changed). */
  private textures(gpu: Gpu, box: SampleBox): [Texture, Texture, Texture] {
    const [, , w, h] = box;
    if (!this.state || !this.more || !this.silt || this.state.w !== w || this.state.h !== h) {
      [this.state, this.more, this.silt].forEach(t => { if (t) gpu.drop(t); });
      this.written = null;
      this.state = gpu.texture('flood', w, h, 'rgba32float');
      this.more = gpu.texture('flood', w, h, 'rgba16float');
      this.silt = gpu.texture('flood', w, h, 'r16float');
      this.stateData = new Float32Array(STATE_NUMBERS * w * h);
      this.moreData = new Uint16Array(MORE_NUMBERS * w * h);
      this.siltData = new Uint16Array(w * h);
    }
    return [this.state, this.more, this.silt];
  }
}
