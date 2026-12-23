// The trunks floods broke, on the live layer (live-pass.ts), drawn by shaders/logs.wgsl: those of the course under way,
// each followed from one of its frames to the next by its number, and once it is laid those the world keeps
// (`Land.logs`). They move only while a course's logs tip or float; lying, they cost no frames. Only the logs in the view
// long enough to be seen are sent to the GPU.
import { Draw, Gpu, Pass, Texture, notMade } from './gpu';
import { LOG_WORDS, type Logs } from './flood-state';
import type { FloodCourse } from './flood-course';
import type { Land } from './land';
import type { LiveFrame, LiveLayer, LiveNeed } from './live-pass';
import { BIND } from './layout';

/** The texels of a log in the texture (shaders/logs.wgsl `log_tex`). */
const LOG_TEXELS = 3;
/** A log shorter than this many target pixels is not drawn (`LOG_LEAST_PX` of the shader, which fades it in above). */
const LEAST_PX = 1;

/** What the logs drawn were read from. */
interface Read { from: Logs; to: Logs; share: number; view: string }

export class LogLive implements LiveLayer {
  /** (A flood's layer: its time is the flood's in the performance log.) */
  readonly name = 'logs';
  /** The live map, whose ground they lie on (none: nothing is drawn). */
  land: Land | null = null;
  private readonly need: LiveNeed = { moves: false, nextMs: Infinity };
  private tex: Texture | null = null;
  private data = new Float32Array(0);
  private read: Read | null = null;
  private count = 0;
  private moving = false;
  private drawn: Draw | null = null;
  /** Each number of the frame before, and its row there. */
  private ids: { of: Logs; rows: Map<number, number> } | null = null;

  constructor(private course: FloodCourse) {}

  warm(gpu: Gpu): void { notMade(gpu, ['logs']); }

  frame(f: LiveFrame): LiveNeed {
    this.prepare(f);
    this.need.moves = this.drawn !== null && this.moving;
    this.need.trees = this.drawn !== null;
    return this.need;
  }

  private prepare(f: LiveFrame): void {
    this.drawn = null;
    const land = this.land, view = this.course.view();
    const from = view ? view.from.logs : land?.logs, to = view ? view.to.logs : land?.logs;
    if (!land || !from || !to || !to.n || f.layerView) return;
    const missing = notMade(f.gpu, ['logs']);
    f.waiting.push(...missing);
    if (missing.length) return;
    const share = view ? view.share : 1, mpp = f.map.cellM / (f.s * f.d), left = Math.round(f.ox * f.d), top = f.oy * f.d;
    const key = `${left},${top},${mpp},${f.w * f.d},${f.h * f.d}`, was = this.read;
    if (!was || was.from !== from || was.to !== to || was.share !== share || was.view !== key) {
      this.fill(f, land, from, to, share, [-left * mpp, -top * mpp, (f.w * f.d - left) * mpp, (f.h * f.d - top) * mpp], mpp);
      this.read = { from, to, share, view: key };
    }
    if (!this.count || !this.tex) return;
    this.drawn = { rect: [0, 0, f.w * f.d, f.h * f.d], instances: this.count, binds: { ...f.binds, [BIND.logTex]: this.tex } };
  }

  /** The row in `logs` of each log's number. */
  private rowsOf(logs: Logs): Map<number, number> {
    if (this.ids?.of !== logs) this.ids = { of: logs, rows: new Map(Array.from(logs.ids, (id, i) => [id, i])) };
    return this.ids.rows;
  }

  /** The logs of `to` in the box `seen` (m from the map's corner, west, north, east, south) long enough to see at `mpp` m a
   * pixel, `share` of the way from `from` (one new since then still stands there), written to the texture. */
  private fill(f: LiveFrame, land: Land, from: Logs, to: Logs, share: number, seen: number[], mpp: number): void {
    const cell = f.map.cellM, rows = from === to ? null : this.rowsOf(from);
    if (this.data.length < 4 * LOG_TEXELS * to.n) this.data = new Float32Array(4 * LOG_TEXELS * Math.ceil(to.n / 256) * 256);
    let n = 0;
    this.moving = false;
    for (let i = 0; i < to.n; i++) {
      const at = LOG_WORDS * i, [x1, y1, turn1, length, width, tip1, afloat] = to.at.subarray(at, at + LOG_WORDS - 1);
      const j = rows ? rows.get(to.ids[i]) : undefined, old = j === undefined ? null : from.at.subarray(LOG_WORDS * j, LOG_WORDS * j + LOG_WORDS - 1);
      const x0 = old ? old[0] : x1, y0 = old ? old[1] : y1, tip0 = old ? old[5] : rows ? 0 : tip1;
      const x = (x0 + (x1 - x0) * share) * cell, y = (y0 + (y1 - y0) * share) * cell, tip = tip0 + (tip1 - tip0) * share;
      if (x < seen[0] - length || y < seen[1] - length || x > seen[2] + length || y > seen[3] + length || length < LEAST_PX * mpp) continue;
      // (Its axis turns the shorter way round.)
      const d = old ? turn1 - old[2] : 0, turn = old ? old[2] + Math.atan2(Math.sin(d), Math.cos(d)) * share : turn1;
      this.moving ||= from !== to && (tip < 1 || afloat > 0);
      const sx = Math.floor(x / cell), sy = Math.floor(y / cell), [gx, gy] = slopeAt(land, x, y);
      this.data.set([sx, sy, x - sx * cell, y - sy * cell, Math.cos(turn), Math.sin(turn), length * Math.sin((Math.PI / 2) * tip), width, tip, afloat, gx, gy], 4 * LOG_TEXELS * n++);
    }
    this.count = n;
    if (n) this.send(f.gpu);
  }

  /** The data sent to the texture, made anew where it grew. */
  private send(gpu: Gpu): void {
    const rows = this.data.length / (4 * LOG_TEXELS);
    if (this.tex && this.tex.h !== rows) { gpu.drop(this.tex); this.tex = null; }
    this.tex ??= gpu.texture('flood', LOG_TEXELS, rows, 'rgba32float');
    gpu.write(this.tex, this.data);
  }

  draw(p: Pass, _f: LiveFrame, trees: Texture): void {
    if (!this.drawn) return;
    this.drawn.binds[BIND.treesTex] = trees;
    p.draw('logs', this.drawn, true);
  }

  lost(): void { this.tex = null; this.read = null; }
}

/** The slope (rise over run, east and south) of the ground under the place (x, y) m from the map's corner, over a
 * sample; flat where its tiles have not come. */
function slopeAt(land: Land, x: number, y: number): [number, number] {
  const half = land.sampleM / 2, h = (dx: number, dy: number) => land.tiles.coarseAt(x + dx, y + dy)?.h;
  const w = h(-half, 0), e = h(half, 0), n = h(0, -half), s = h(0, half);
  return w === undefined || e === undefined || n === undefined || s === undefined ? [0, 0] : [(e - w) / land.sampleM, (s - n) / land.sampleM];
}
