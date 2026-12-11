// The lines on the live map (handover 10.9): the long ways between the areas the herds went over the years, and the paths inside the squares
// (plan: animal-view.ts), white and thin, a soft pulse running along each, drawn over the animals by one draw of one quad a segment
// (shaders/lines.wgsl) from a small data texture (line-list.ts). The places are metres of the map and the vertex stage makes pixels of
// them, so a pan or a zoom costs the page nothing: the texture is written only when the set of lines changes (a new set, or the lines
// that came in settling), and the layer makes no array at a frame. How much of each class shows is the animal view's share of it
// (`ways`, `paths`). The layer asks for no more than `LINES_HZ` beats of its own a second (the map's frames at a faster gear draw it too),
// and `LINES_SLOW_HZ` where the map is drawn at fewer pixels than the screen's.
import { between } from './between';
import type { AnimalView } from './animal-view';
import { Draw, Gpu, Pass, Texture, notMade } from './gpu';
import { BIND, LINES_ACROSS, LINE_PATH, LINE_TEXELS } from './layout';
import { Line, LineList } from './line-list';
import { RIDER_APART_PX, RIDER_BEAT_MS, ridersOf } from './line-riders';
import type { SignPlan } from './sign-list';
import type { LiveFrame, LiveLayer } from './live-pass';

export type { Line } from './line-list';

/** The live layer is drawn this many times a second while lines show (the card's frames at a faster gear draw it too), and where the map is
 * drawn at fewer pixels than the screen's. */
export const LINES_HZ = 15, LINES_SLOW_HZ = 8;
/** What puts the lines of a map of `w` x `h` squares of `cellM` m: asked when the map's size changes. */
export type LineSource = (map: { w: number; h: number; cellM: number }) => Line[];
/** The floats of the uniforms (shaders/lines.wgsl `Lines`): the list's origin on the target (px) and the pixels a metre and a css px take; the real time and the share of each class. */
const UNIFORM_FLOATS = 8;

export class Lines implements LiveLayer {
  private list = new LineList();
  private texture: Texture | null = null;
  private rows = 0;
  private readonly buffer = new ArrayBuffer(4 * UNIFORM_FLOATS);
  private readonly uniforms = new Float32Array(this.buffer);
  private readonly drawn: Draw = { rect: [0, 0, 0, 0], instances: 0, binds: {} };
  private shows = false;
  /** The map the lines were last asked of (squares across and down, a square's metres). */
  private map = [0, 0, 0];
  /** Whether lines are drawn (the Animals panel's trails switch), the lines now, and when the riders were last put (ms) and whether any were. */
  visible = true;
  private set_: Line[] = [];
  private ridersAt = -Infinity;
  private riding = false;

  /** `look` says how much of each class shows; `source` puts the lines of a map; `wake` asks the map to look again at what moves; `ride` is given the riders (signs.ts `setRiders`). */
  constructor(private look: AnimalView, private source: LineSource, private wake: () => void, private ride: (plans: SignPlan[]) => void) {}

  /** The lines are asked of the source again at the next frame (the herds they carry changed). */
  refresh(): void { this.map[0] = 0; }

  /** The lines are now `lines` (they come in over those shown). */
  set(lines: Line[]): void {
    this.set_ = lines;
    this.list.replace(lines, between.live().realS);
    this.wake();
  }

  prepare(f: LiveFrame): void {
    this.shows = false;
    const m = this.map, { w, h, cellM } = f.map;
    if (f.layerView || w <= 0) return;
    if (m[0] !== w || m[1] !== h || m[2] !== cellM) { m[0] = w; m[1] = h; m[2] = cellM; this.set(this.source(f.map)); }
    const moment = between.live(), share = this.look.at(moment.ms / 1000);
    this.putRiders(f, moment.ms, share);
    if (!this.visible || share.ways + share.paths <= 0 || this.list.segments === 0) return;
    if (notMade(f.gpu, ['lines']).length) { f.waiting.push('lines'); return; }
    this.list.settle(moment.realS);
    if (this.list.due || !this.texture) this.send(f.gpu);
    const u = this.uniforms, scale = (f.s * f.d) / cellM, [x, y] = this.list.origin;
    u[0] = (f.ox + (x / cellM) * f.s) * f.d; u[1] = (f.oy + (y / cellM) * f.s) * f.d; u[2] = scale; u[3] = f.d;
    u[4] = moment.realS; u[5] = share.ways; u[6] = share.paths;
    const d = this.drawn;
    d.rect[2] = f.w * f.d; d.rect[3] = f.h * f.d;
    d.instances = this.list.segments;
    d.binds[BIND.lines] = this.buffer;
    d.binds[BIND.linesTex] = this.texture!;
    this.shows = true;
  }

  /** Put the riders of the lines that show, twice a second: none while lines are hidden or their classes show less than half. */
  private putRiders(f: LiveFrame, ms: number, share: { ways: number; paths: number }): void {
    if (ms - this.ridersAt < RIDER_BEAT_MS && this.ridersAt <= ms) return;
    this.ridersAt = ms;
    const plans = this.visible ? ridersOf(this.set_, ms / 1000, kind => (kind === LINE_PATH ? share.paths : share.ways), (RIDER_APART_PX * f.map.cellM) / f.s) : [];
    if (plans.length === 0 && !this.riding) return;
    this.riding = plans.length > 0;
    this.ride(plans);
  }

  draw(p: Pass): void { if (this.shows) p.draw('lines', this.drawn, true); }

  /** The layer is drawn at a pace while lines show: their pulse runs by the real time. */
  moving(): number | null { return this.shows ? 1000 / LINES_HZ : null; }

  /** The same where the map is drawn at fewer pixels than the screen's. */
  slow(): number | null { return this.shows ? 1000 / LINES_SLOW_HZ : null; }

  /** Send the list's numbers to the card: in a texture made anew where the list outgrew it. */
  private send(gpu: Gpu): void {
    const list = this.list;
    if (!this.texture || list.capacity !== this.rows) {
      if (this.texture) gpu.drop(this.texture);
      this.texture = gpu.texture('lines', LINES_ACROSS * LINE_TEXELS, list.capacity, 'rgba32float');
      this.rows = list.capacity;
    }
    gpu.write(this.texture, list.data);
    list.due = false;
  }

  /** The layer lets go of its texture (the scene is replaced). */
  drop(gpu: Gpu): void { if (this.texture) gpu.drop(this.texture); this.texture = null; this.rows = 0; this.map = [0, 0, 0]; }
}
