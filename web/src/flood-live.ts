// The flood on the live layer (live-pass.ts): the moving water of a flood's course (flood-course.ts), drawn over the slow
// picture at every beat from the course's clock by shaders/moving_flood.wgsl. The numbers of the two frames the clock
// stands between are written here when the frames change (flood-state.ts: the depth, the current, the time since the liquid
// came and the water's level of each sample); the program blends them at the clock's share and sets the level against the
// map's own ground at every pixel, so the waterline comes from the blended numbers, never from blended pixels. Once the
// course is laid and the map shows it, the water the floods left standing (`Land.standing`, the depth of the course's last
// frame) is drawn by the same path, still, and as the sheet drains from month to month (`Land.standingBefore` to
// `standing`, at the clock's share). Over the map's own liquid it draws the silt the course's backwash has carried there so
// far (the frame's `silt`), and once it is laid the silt the floods carried out (`Land.standing`), by one rule
// (lib/flood_ways.wgsl `silt_share`): the map draws none. The
// trees of the slow picture hide the flood where they stand in front (lib/trees_read.wgsl); where they are drawn as the
// cover's field, their crowns hide it by the share of the ground they close, as far as they stand out of it
// (flood-state.ts `canopyOf`). The trees its water takes go as its front passes, in the slow picture and in the field
// (flood-fallen.ts): their crowns hide it no more (their trunks are logs, log-live.ts). Its textures hold floats read texel by texel (no float target, no filtering of floats),
// which every WebGL2 card reads.
import { Draw, Pass, Texture, Uniforms, notMade, type Gpu } from './gpu';
import { between } from './between';
import type { Squares } from './plate-grid';
import type { Land } from './land';
import type { LiveFrame, LiveLayer, LiveNeed } from './live-pass';
import type { CourseFrame, CourseView, FloodCourse } from './flood-course';
import type { CoverField, Kinds } from './canopy';
import { BoxGround, CANOPY_NUMBERS, EMPTY_FRAME, MORE_NUMBERS, SampleBox, SILT_NUMBERS, STATE_NUMBERS, canopyOf, drawnBox, groundOf, pairOf } from './flood-state';
import { BIND, REAL_WRAP_S } from './layout';

/** How strongly the shade of the trees darkens the water under them, 0..1 (lib/live_depth.wgsl). */
const SHADE_STRENGTH = 0.5;
/** The uniforms of lib/course.wgsl (`Course`), four-wide members. */
const COURSE_VEC4S = 4;

export class FloodLive implements LiveLayer {
  readonly name = 'flood';
  /** The live map, whose ground the flood stands on (none: nothing is drawn). */
  land: Land | null = null;
  private drawn: { rect: number[]; binds: Draw['binds'] } | null = null;
  private readonly need: LiveNeed = { moves: false, nextMs: Infinity };
  /** The ground under the box drawn, and the version of the tiles it was read from (`GroundTiles.liquidVersion`). */
  private ground: BoxGround | null = null;
  private groundAt = -1;
  /** The trees' canopy over the box drawn (flood-state.ts `canopyOf`), and the box and the field it was read from; and
   * that canopy less the crowns the course took (`fallen`). */
  private canopy: { box: string; field: CoverField | null; over: Float32Array } | null = null;
  private standing: { over: Float32Array; fallen: Float32Array | null; left: Float32Array } | null = null;
  /** The frame whose shares of fallen trees the live map holds. */
  private fallen: CourseFrame | null = null;
  /** The state's textures and their data, of the size of the box. */
  private state: Texture | null = null;
  private more: Texture | null = null;
  private silt: Texture | null = null;
  private data = { state: new Float32Array(0), more: new Uint16Array(0), silt: new Uint16Array(0) };
  private reached: Squares | null = null;
  /** The course's uniforms and the times the liquid came, as this frame holds them (null: no flood this frame), and the
   * ones of no flood (a box of no size). */
  private times: Draw['binds'] | null = null;
  private none: Draw['binds'] | null = null;
  /** What the state's textures hold now (null: to be written). */
  private written: { from: CourseFrame; to: CourseFrame; ground: BoxGround; canopy: Float32Array } | null = null;

  /** `cover`: the cover of the frame shown (none: no cover is drawn). */
  constructor(private course: FloodCourse, private cover: () => Kinds | null) {}

  /** The trees the course under way has taken, by the frame before the clock (the front has passed what it holds), set
   * for the live map's draws (land.ts `fallen`); none once the map shows the course laid (its dead are the core's then).
   * Whether they changed: the slow picture is to be drawn anew. */
  fell(): boolean {
    const land = this.land, view = this.course.view(), was = this.fallen;
    if (!land || !view) {
      this.fallen = null;
      land?.fallen.clear();
      return was !== null;
    }
    const f = view.from;
    if (was === f) return false;
    this.fallen = f;
    land.fallen.set(f.fallen, [f.first[0], f.first[1], f.w, f.h], land.sampleM);
    return true;
  }

  /** The squares the course under way lies over, or the last that did (null: none yet): the ground it marks and the trees it breaks, for the ground's catch-up (ground-catchup.ts). */
  box(): Squares | null {
    const land = this.land, f = this.course.view()?.from;
    if (land && f) {
      const k = land.sampleM / land.tiles.map.cell_m;
      this.reached = [Math.floor(f.first[0] * k), Math.floor(f.first[1] * k), Math.ceil((f.first[0] + f.w) * k), Math.ceil((f.first[1] + f.h) * k)];
    }
    return this.reached;
  }

  /** What the course under way does to the map's ground now, by the frame before the clock, as `fell` reads
   * it: the channels it swells and the ground it marks as flooded, set into the live map (land.ts `courseOn`); none once
   * the map shows the course laid (the laid world's flood holds them then: the same at the laying). Whether they changed:
   * the slow picture is to be drawn anew. */
  mark(): boolean {
    return this.land?.courseOn(this.course.view()?.from ?? null) ?? false;
  }

  /** At each frame the course is asked for the frames the clock will want soon (`FloodCourse.tick`); the layer moves while a course runs and while the water a
   * course left stands or drains (its surface drifts by the clock it draws at, `standingView`). */
  frame(f: LiveFrame): LiveNeed {
    this.course.tick();
    this.prepare(f);
    this.need.moves = this.course.active() || !!this.land?.standing || !!this.land?.standingBefore && between.running();
    this.need.trees = this.drawn !== null;
    this.need.water = this.drawn !== null;
    return this.need;
  }

  /** Decide the draw of the frame: the state's textures written where the frames, the ground or the canopy changed, and the box of the target the flood covers. */
  private prepare(f: LiveFrame): void {
    const { gpu, ox, oy, s, d, w: W, h: H, map } = f;
    this.drawn = null;
    this.times = null;
    const land = this.land, view = this.course.view() ?? this.standingView();
    if (!view || f.layerView || !land) return;
    const laws = land.lawBinds(gpu, land.screen, between.ground()), mpp = map.cellM / (s * d), missing = notMade(gpu, ['moving_flood']);
    f.waiting.push(...missing);
    if (!laws || missing.length) return;
    const side = land.sampleM, box = drawnBox(view.from, view.to, land.samples.across, land.samples.down), g = this.groundFor(land, box, side);
    const left = Math.round(ox * d), top = oy * d, px = (m: number) => m / mpp;
    const x0 = Math.floor(Math.max(left + px(box[0] * side), 0)), y0 = Math.floor(Math.max(top + px(box[1] * side), 0));
    const x1 = Math.ceil(Math.min(left + px((box[0] + box[2]) * side), W * d)), y1 = Math.ceil(Math.min(top + px((box[1] + box[3]) * side), H * d));
    if (x1 <= x0 || y1 <= y0) return;
    const [state, more, silt] = this.textures(gpu, box), was = this.written, canopy = this.standingFor(this.canopyFor(map.cellM, box, side), box);
    if (!was || was.ground !== g || was.canopy !== canopy || was.from !== view.from || was.to !== view.to) {
      pairOf(view.from, view.to, g, canopy, land.samples.across, this.data);
      gpu.write(state, this.data.state);
      gpu.write(more, this.data.more);
      gpu.write(silt, this.data.silt);
      this.written = { from: view.from, to: view.to, ground: g, canopy };
    }
    const u = new Uniforms(COURSE_VEC4S).vec4(box[0] * side, box[1] * side, side).vec4(box[2], box[3])
      .vec4(SHADE_STRENGTH, this.course.view() ? 0 : 1, view.share, view.to.time - view.time).vec4(view.realS % REAL_WRAP_S, view.pace);
    this.times = { [BIND.course]: u.buffer, [BIND.courseMore]: more };
    this.drawn = { rect: [x0, y0, x1 - x0, y1 - y0], binds: { ...laws, ...this.times, [BIND.courseState]: state, [BIND.courseSilt]: silt, ...f.binds } };
  }

  /** The bindings of `arrived` (lib/course.wgsl) on `gpu` for the frame: where the liquid of the flood drawn has come, for
   * the fire's draws, asked after this layer's `frame`. */
  arrivals(gpu: Gpu): Draw['binds'] {
    if (this.times) return this.times;
    if (!this.none) {
      const more = gpu.texture('flood', 1, 1, 'rgba16float');
      gpu.write(more, new Uint16Array(MORE_NUMBERS));
      this.none = { [BIND.course]: new Uniforms(COURSE_VEC4S).buffer, [BIND.courseMore]: more };
    }
    return this.none;
  }

  draw(p: Pass, _f: LiveFrame, trees: Texture): void {
    if (!this.drawn) return;
    this.drawn.binds[BIND.treesTex] = trees;
    p.draw('moving_flood', this.drawn, true);
  }

  /** The water the floods left standing as the layer draws it, still, draining from the month before to the latest (null:
   * none stands and none stood). */
  private standingView(): CourseView | null {
    const to = this.land?.standing ?? null, from = this.land?.standingBefore ?? null;
    if (!to && !from) return null;
    return { from: from ?? EMPTY_FRAME, to: to ?? EMPTY_FRAME, share: between.now().share, time: 0, realS: this.course.standingS(), pace: 1 };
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
    const field = this.cover()?.field ?? null, was = this.canopy;
    if (!was || was.box !== box.join() || was.field !== field) this.canopy = { box: box.join(), field, over: canopyOf(field, squareM, box, side) };
    return this.canopy!.over;
  }

  /** The canopy `over` box `box` less the crowns of the trees the course took (`fallen`): made again where either
   * changed. */
  private standingFor(over: Float32Array, box: SampleBox): Float32Array {
    const f = this.fallen, was = this.standing;
    if (was && was.over === over && was.fallen === (f?.fallen ?? null)) return was.left;
    const left = over.slice(), [x0, y0, w, h] = box;
    if (f) {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const gx = x0 + x - f.first[0], gy = y0 + y - f.first[1];
        if (gx >= 0 && gy >= 0 && gx < f.w && gy < f.h) left[CANOPY_NUMBERS * (y * w + x)] *= 1 - f.fallen[gy * f.w + gx];
      }
    }
    this.standing = { over, fallen: f?.fallen ?? null, left };
    return left;
  }

  /** The state's textures of box `box`'s size (made anew where it changed). */
  private textures(gpu: Gpu, box: SampleBox): [Texture, Texture, Texture] {
    const [, , w, h] = box;
    if (!this.state || !this.more || !this.silt || this.state.w !== w || this.state.h !== 2 * h) {
      [this.state, this.more, this.silt].forEach(t => { if (t) gpu.drop(t); });
      this.written = null;
      this.state = gpu.texture('flood', w, 2 * h, 'rgba32float');
      this.more = gpu.texture('flood', w, h, 'rgba16float');
      this.silt = gpu.texture('flood', w, h, 'rg16float');
      this.data = { state: new Float32Array(2 * STATE_NUMBERS * w * h), more: new Uint16Array(MORE_NUMBERS * w * h), silt: new Uint16Array(SILT_NUMBERS * w * h) };
    }
    return [this.state, this.more, this.silt];
  }
}
