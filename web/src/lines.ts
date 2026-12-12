// The lines on the live map (handover 10.9): at a faster gear the treks (treks.ts: the way a lot of members walks to another cell, shown
// behind its head and fading as it grows old) and the paths inside the squares (a soft pulse running along each), white and thin, drawn
// over the animals by one draw of one quad a segment (shaders/lines.wgsl) from a small data texture (line-list.ts). The places are metres
// of the map and the vertex stage makes pixels of them, and a trek's head is worked out by the card from the real time, so a pan, a zoom
// or a trek that walks costs the page nothing: the texture is written only when the set of lines changes (a new set, or the lines
// that came in settling), and the layer makes no array at a frame. The list holds the lines in view and a margin about it (`MARGIN_VIEWS` of the
// view's size each side), laid again when the view leaves the margin (at once) or leaves its inner part and has rested: a pan inside the
// margin writes nothing. How much of each class shows is the animal view's share of it
// (`treks`, `paths`). The layer asks for no more than `LINES_HZ` beats of its own a second (the map's frames at a faster gear draw it too),
// and `LINES_SLOW_HZ` where the map is drawn at fewer pixels than the screen's.
import { between } from './between';
import type { AnimalView } from './animal-view';
import { Draw, Gpu, Pass, Texture, notMade } from './gpu';
import { BIND, LINES_ACROSS, LINE_TEXELS } from './layout';
import { Line, LineList, trekSpeed } from './line-list';
import type { Box, Sight } from './trail-book';
import { MOVE_REST_MS } from './map-camera';
import type { LiveFrame, LiveLayer } from './live-pass';
import { spend } from './cost';

export type { Line } from './line-list';

/** The live layer is drawn this many times a second while lines show (the card's frames at a faster gear draw it too), and where the map is
 * drawn at fewer pixels than the screen's. */
export const LINES_HZ = 15, LINES_SLOW_HZ = 8;
/** The list holds the lines within `MARGIN_VIEWS` of the view's size about the view it was laid for. It is laid again when the view leaves that
 * margin (at once), or leaves `INNER_VIEWS` of its size about it and has rested. */
const MARGIN_VIEWS = 0.75, INNER_VIEWS = 0.4;
/** The floats of the uniforms (shaders/lines.wgsl `Lines`): the list's origin on the target (px) and the pixels a metre and a css px take; the real time, the share of each class and the treks' speed; the pulse's look. */
const UNIFORM_FLOATS = 12;

/** The pulse of a path: how far its tail reaches behind its head (css px: pulses run into each other's tails and fill most of a line) and how often
 * a pulse comes (s; a divisor of `REAL_WRAP_S`, so nothing jumps when the clock wraps). */
const PULSE_TAIL_PX = 130, PULSE_PERIOD_S = 8;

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
  /** The view now (m from the map's corner) and the box the list holds the lines of; none yet. */
  private seen: Box = [0, 0, 0, 0];
  private held: Box | null = null;
  private inner: Box = [0, 0, 0, 0];
  private movedAt = 0;
  /** The metres a css px takes at the view now. */
  private mpp = 0;
  /** Whether lines are drawn (the Animals panel's trails switch). */
  visible = true;

  /** `look` says how much of each class shows; `wake` asks the map to look again at what moves. */
  constructor(private look: AnimalView, private wake: () => void) {}

  /** The lines of source `name` are now `lines` (they come in over those shown): the lines of every source, strongest first. */
  put(name: string, lines: Line[]): void {
    this.sources.set(name, lines);
    this.all = [...this.sources.values()].flat().sort((a, b) => b.used - a.used);
    this.boxes = this.all.map(lineBox);
    this.held = null;
  }

  /** The view now and the metres a css px takes (none: not drawn yet). */
  sight(): Sight | null { return this.mpp > 0 ? { view: this.seen, mpp: this.mpp } : null; }

  /** The lines on the list. */
  get shown(): Line[] { return this.onList; }

  /** Whether the view has stood still for a moment: what is built waits for it. */
  resting(): boolean { return performance.now() - this.movedAt >= MOVE_REST_MS; }

  /** Lay the list again where the view left the box it holds the lines of (see `MARGIN_VIEWS`). */
  private follow(): void {
    const v = this.seen;
    if (this.held && inside(v, this.held) && (inside(v, this.inner) || !this.resting())) return;
    this.held = grown(v, MARGIN_VIEWS); this.inner = grown(v, INNER_VIEWS);
    const [west, north, east, south] = this.held;
    const keep = this.all.map((_, i) => i).filter(i => { const b = this.boxes[i]; return b[2] >= west && b[0] <= east && b[3] >= north && b[1] <= south; });
    this.onList = keep.map(i => this.all[i]);
    this.list.replace(this.onList, between.live().realS);
    this.wake();
  }

  prepare(f: LiveFrame): void {
    this.shows = false;
    const { w, cellM } = f.map, m = this.seen;
    if (f.layerView || w <= 0) return;
    const per = cellM / f.s, west = -f.ox * per, north = -f.oy * per, east = west + f.w * per;
    if (west !== m[0] || north !== m[1] || east !== m[2]) this.movedAt = performance.now();
    this.mpp = per;
    m[0] = west; m[1] = north; m[2] = east; m[3] = north + f.h * per;
    // (The treks show at every zoom of a faster gear, the paths where few squares are in view: both of the fast share.)
    const moment = between.live(), look = this.look.at(moment.ms / 1000), fast = look.treks + look.paths;
    if (fast > 0 && this.all.length) this.follow();
    if (!this.visible || fast <= 0 || this.all.length === 0) return;
    if (this.list.segments === 0) return;
    if (notMade(f.gpu, ['lines']).length) { f.waiting.push('lines'); return; }
    this.list.settle(moment.realS);
    if (this.list.due || !this.texture) this.send(f.gpu);
    const u = this.uniforms, scale = (f.s * f.d) / cellM, [x, y] = this.list.origin;
    u[0] = (f.ox + (x / cellM) * f.s) * f.d; u[1] = (f.oy + (y / cellM) * f.s) * f.d; u[2] = scale; u[3] = f.d;
    u[4] = moment.realS; u[5] = fast; u[6] = look.paths; u[7] = trekSpeed(cellM);
    u[8] = PULSE_TAIL_PX; u[9] = PULSE_PERIOD_S;
    const d = this.drawn;
    d.rect[2] = f.w * f.d; d.rect[3] = f.h * f.d;
    d.instances = this.list.segments;
    d.binds[BIND.lines] = this.buffer;
    d.binds[BIND.linesTex] = this.texture!;
    this.shows = true;
  }

  draw(p: Pass): void { if (this.shows) p.draw('lines', this.drawn, true); }

  /** The layer is drawn at a pace while lines show: a path's pulse and a trek's head run by the real time. */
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
