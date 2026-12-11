// The lines on the live map (handover 10.9): the long ways between the areas the herds went over the years, and the paths inside the squares
// (plan: animal-view.ts), white and thin, a soft pulse running along each, drawn over the animals by one draw of one quad a segment
// (shaders/lines.wgsl) from a small data texture (line-list.ts). The places are metres of the map and the vertex stage makes pixels of
// them, so a pan or a zoom costs the page nothing: the texture is written only when the set of lines changes (a new set, or the lines
// that came in settling), and the layer makes no array at a frame. The list holds the lines in view and a margin about it (`MARGIN_VIEWS` of the
// view's size each side), laid again when the view leaves the margin (at once) or leaves its inner part and has rested: a pan inside the
// margin writes nothing. How much of each class shows is the animal view's share of it
// (`ways`, `paths`). The layer asks for no more than `LINES_HZ` beats of its own a second (the map's frames at a faster gear draw it too),
// and `LINES_SLOW_HZ` where the map is drawn at fewer pixels than the screen's.
import { between } from './between';
import type { AnimalView } from './animal-view';
import { Draw, Gpu, Pass, Texture, notMade } from './gpu';
import { BIND, LINES_ACROSS, LINE_PATH, LINE_TEXELS, LINE_WAY, LINE_WAY_UNDER } from './layout';
import { Line, LineList } from './line-list';
import { cutAt } from './line-cut';
import type { Herd } from './herd-places';
import type { Box, Sight } from './trail-book';
import { RIDER_APART_PX, RIDER_BEAT_MS, ridersOf } from './line-riders';
import type { SignPlan } from './sign-list';
import { MOVE_REST_MS } from './map-policy';
import type { LiveFrame, LiveLayer } from './live-pass';
import { spend } from './cost';

export type { Line } from './line-list';

/** The live layer is drawn this many times a second while lines show (the card's frames at a faster gear draw it too), and where the map is
 * drawn at fewer pixels than the screen's. */
export const LINES_HZ = 15, LINES_SLOW_HZ = 8;
/** The list holds the lines within `MARGIN_VIEWS` of the view's size about the view it was laid for. It is laid again when the view leaves that
 * margin (at once), or leaves `INNER_VIEWS` of its size about it and has rested. */
const MARGIN_VIEWS = 0.75, INNER_VIEWS = 0.4;
/** The floats of the uniforms (shaders/lines.wgsl `Lines`): the list's origin on the target (px) and the pixels a metre and a css px take; the real time and the share of each class. */
const UNIFORM_FLOATS = 12;

/** A look of the pulse: how far its tail reaches behind its head (css px) and how often a pulse comes (s; a divisor of `REAL_WRAP_S`, so nothing jumps when the clock wraps). */
export interface PulseLook { tailPx: number; periodS: number }
/** The two looks: pulses with a long tail that run into each other's tails and fill most of a line, and short comets far apart. */
export const PULSE_LONG: PulseLook = { tailPx: 130, periodS: 8 }, PULSE_SHORT: PulseLook = { tailPx: 36, periodS: 4 };

const inside = (a: Box, b: Box): boolean => a[0] >= b[0] && a[1] >= b[1] && a[2] <= b[2] && a[3] <= b[3];
const lineBox = (l: Line): Box => {
  let [w, n, e, s] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of l.points) { w = Math.min(w, p[0]); n = Math.min(n, p[1]); e = Math.max(e, p[0]); s = Math.max(s, p[1]); }
  return [w, n, e, s];
};
const grown = (a: Box, by: number): Box => [a[0] - by * (a[2] - a[0]), a[1] - by * (a[3] - a[1]), a[2] + by * (a[2] - a[0]), a[3] + by * (a[3] - a[1])];

export class Lines implements LiveLayer {
  private list = new LineList();
  private texture: Texture | null = null;
  private rows = 0;
  private readonly buffer = new ArrayBuffer(4 * UNIFORM_FLOATS);
  private readonly uniforms = new Float32Array(this.buffer);
  private readonly drawn: Draw = { rect: [0, 0, 0, 0], instances: 0, binds: {} };
  private shows = false;
  /** The lines of each source (`put`), strongest first, their boxes (west, north, east, south, m), and the lines on the list. */
  private sources = new Map<string, Line[]>();
  private all: Line[] = [];
  private boxes: Box[] = [];
  private onList: Line[] = [];
  private onBoxes: Box[] = [];
  /** The view now (m from the map's corner) and the box the list holds the lines of; none yet. */
  private seen: Box = [0, 0, 0, 0];
  private held: Box | null = null;
  private inner: Box = [0, 0, 0, 0];
  private movedAt = 0;
  /** The metres a css px takes at the view now. */
  private mpp = 0;
  /** The squares (`x:y`) whose paths are built: the long ways inside them are lines of their own (`cutAt`), shown as ways alone. */
  private built = new Set<string>();
  private cutFor = 0;
  /** The look of the pulse. */
  pulse = PULSE_LONG;

  /** Whether lines are drawn (the Animals panel's trails switch), when the riders were last put (ms) and whether any were. */
  visible = true;
  private ridersAt = -Infinity;
  private riding = false;
  private herdsStale = true;
  private cellM = 0;

  /** `look` says how much of each class shows; `wake` asks the map to look again at what moves; `ride` is given the riders (signs.ts `setRiders`);
   * `herds` are the herds now, each line carrying the nearest herd of its animal for its rider. */
  constructor(private look: AnimalView, private wake: () => void, private ride: (plans: SignPlan[]) => void, private herds: () => Herd[]) {}

  /** The lines' herds are chosen again at the next frame (the herds changed). */
  refresh(): void { this.herdsStale = true; }

  /** The lines of source `name` are now `lines` (they come in over those shown). */
  put(name: string, lines: Line[]): void {
    this.sources.set(name, lines);
    this.lay();
  }

  /** The paths of squares `squares` (`x:y`) are built: the long ways in them show as ways alone, where the paths stand in for them in the squares not built. */
  cover(squares: Set<string>): void {
    this.built = squares;
    this.lay();
  }

  /** The lines of every source, the long ways cut at the squares built (once the size of a square is known), strongest first. */
  private lay(): void {
    const ways = (l: Line): Line[] => (l.kind === LINE_WAY && this.cellM > 0 && this.built.size > 0 ? cutAt(l, this.cellM, this.built) : [l]);
    this.all = [...this.sources.values()].flat().flatMap(ways).sort((a, b) => b.used - a.used);
    this.boxes = this.all.map(lineBox);
    this.cutFor = this.cellM;
    this.held = null;
    this.herdsStale = true;
  }


  /** The view now and the metres a css px takes (none: not drawn yet). */
  sight(): Sight | null { return this.mpp > 0 ? { view: this.seen, mpp: this.mpp } : null; }

  /** The lines on the list. */
  get shown(): Line[] { return this.onList; }

  /** Whether the view has stood still for a moment: what is built waits for it. */
  resting(): boolean { return performance.now() - this.movedAt >= MOVE_REST_MS; }

  /** Give each line the nearest herd of its animal (m from the line's first point): the herd whose rider goes along it (none: no rider). */
  private chooseHerds(): void {
    const herds = this.herds(), m = this.cellM, by = new Map<number, Herd[]>();
    for (const h of herds) (by.get(h.animal) ?? by.set(h.animal, []).get(h.animal)!).push(h);
    for (const l of this.all) {
      let best: Herd | null = null, near = Infinity;
      for (const h of by.get(l.animal) ?? []) {
        const d = Math.hypot(h.sx * m + h.home[0] - l.points[0][0], h.sy * m + h.home[1] - l.points[0][1]);
        if (d < near) { near = d; best = h; }
      }
      l.herd = best;
    }
    this.herdsStale = false;
  }

  /** The share of the long ways and of the paths that shows at real time `t` (s), and of the long ways inside the squares whose paths are built: the animal view's, the
   * ways also standing for the paths where these are not built (`LINE_WAY_UNDER`). */
  private sharesAt(t: number): { ways: number; paths: number; under: number } {
    const look = this.look.at(t);
    return { ways: look.ways + look.paths, paths: look.paths, under: look.ways };
  }

  /** Put the riders of the lines in view, twice a second: none while lines are hidden or their classes show less than half. */
  private putRiders(ms: number, share: { ways: number; paths: number; under: number }): void {
    if (ms - this.ridersAt < RIDER_BEAT_MS && this.ridersAt <= ms) return;
    this.ridersAt = ms;
    const [w, n, e, s] = this.seen, inView = this.onList.filter((_, i) => { const b = this.onBoxes[i]; return b[2] >= w && b[0] <= e && b[3] >= n && b[1] <= s; });
    const plans = this.visible ? ridersOf(inView, ms / 1000, kind => (kind === LINE_PATH ? share.paths : kind === LINE_WAY_UNDER ? share.under : share.ways), RIDER_APART_PX * this.mpp) : [];
    if (plans.length === 0 && !this.riding) return;
    this.riding = plans.length > 0;
    this.ride(plans);
  }

  /** Lay the list again where the view left the box it holds the lines of (see `MARGIN_VIEWS`). */
  private follow(): void {
    const v = this.seen;
    if (this.held && inside(v, this.held) && (inside(v, this.inner) || !this.resting())) return;
    this.held = grown(v, MARGIN_VIEWS); this.inner = grown(v, INNER_VIEWS);
    const [west, north, east, south] = this.held;
    const keep = this.all.map((_, i) => i).filter(i => { const b = this.boxes[i]; return b[2] >= west && b[0] <= east && b[3] >= north && b[1] <= south; });
    this.onList = keep.map(i => this.all[i]); this.onBoxes = keep.map(i => this.boxes[i]);
    this.list.replace(this.onList, between.live().realS);
    this.wake();
  }

  prepare(f: LiveFrame): void {
    this.shows = false;
    const { w, cellM } = f.map, m = this.seen;
    if (f.layerView || w <= 0) return;
    this.cellM = cellM;
    if (this.cutFor !== cellM) this.lay();
    const per = cellM / f.s, west = -f.ox * per, north = -f.oy * per, east = west + f.w * per;
    if (west !== m[0] || north !== m[1] || east !== m[2]) this.movedAt = performance.now();
    this.mpp = per;
    m[0] = west; m[1] = north; m[2] = east; m[3] = north + f.h * per;
    const moment = between.live(), share = this.sharesAt(moment.ms / 1000);
    if (this.herdsStale && this.all.length) this.chooseHerds();
    if (share.ways + share.paths > 0 && this.all.length) this.follow();
    this.putRiders(moment.ms, share);
    if (!this.visible || share.ways + share.paths <= 0 || this.all.length === 0) return;
    if (this.list.segments === 0) return;
    if (notMade(f.gpu, ['lines']).length) { f.waiting.push('lines'); return; }
    this.list.settle(moment.realS);
    if (this.list.due || !this.texture) this.send(f.gpu);
    const u = this.uniforms, scale = (f.s * f.d) / cellM, [x, y] = this.list.origin;
    u[0] = (f.ox + (x / cellM) * f.s) * f.d; u[1] = (f.oy + (y / cellM) * f.s) * f.d; u[2] = scale; u[3] = f.d;
    u[4] = moment.realS; u[5] = share.ways; u[6] = share.paths; u[7] = share.under;
    u[8] = this.pulse.tailPx; u[9] = this.pulse.periodS;
    const d = this.drawn;
    d.rect[2] = f.w * f.d; d.rect[3] = f.h * f.d;
    d.instances = this.list.segments;
    d.binds[BIND.lines] = this.buffer;
    d.binds[BIND.linesTex] = this.texture!;
    this.shows = true;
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
    spend('line bytes', list.data.byteLength);
    list.due = false;
  }

  /** The layer lets go of its texture (the scene is replaced). */
  drop(gpu: Gpu): void { if (this.texture) gpu.drop(this.texture); this.texture = null; this.rows = 0; this.held = null; }
}
