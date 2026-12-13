// The trails and the paths of the squares in view, built from the groups of the timetable now (walk-trails.ts), the only maker of ways on the ground. The
// ways of a square are planned here, a task of the schedule (`step`) in slices of `TRAIL_WORK_MS` ms, the squares nearest the middle of the view first, none while the player's hand is on the map; the worker settles them (path-worker.ts).
// A square's trails are handed to the GPU as the segments of those that lie in the rectangle a draw covers (`binds`, the uniforms `BIND.trails`) and drawn into the ground; its paths are put
// in the lines' layer (path-lines.ts, lines.ts). A square is built again only when what its lines are made of (walk-trails.ts `trailInputs`) has stood changed
// for `REBUILD_REST_S`; the lines before stay till the new are whole, and the trails fade from the old to the new over the way the frames fade (between.ts `share`),
// the paths by the lines' own fade. The slow layer: the trails are as old as the month the takers are, not the real clock's.
import { PATH_SQUARES_MOST } from './live-lod';
import { trailInputs, type TrailPlan } from './walk/walk-trails';
import { TRAIL_SHOWS, type SquareTrails, type Trail } from './walk/walk-trail-solve';
import { PathClient } from './path-client';
import { BIND, TRAIL_SEGS } from './layout';
import { type Draw, Uniforms } from './gpu';
import type { Line } from './line-list';
import { pathLines } from './path-lines';
import { Priority, schedule } from './schedule';
import { beatenShare, bodyWidthM } from './walk/walk-nav-law';
import type { Timetable } from './walk/walk-timetable';
import { timed } from './cost';

/** The vec4s a segment takes in the uniforms (its ends; its half width, cover trodden, stream and metres along). */
const TRAIL_SEG_VEC4S = 2;
/** The ms of a draw the book may spend on building trails. */
const TRAIL_WORK_MS = 3;
/** A trail's width over its bodies' as it carries more passes than it shows at: `TRAIL_WIDTH_PER_DOUBLING` of it more for each doubling, at most `TRAIL_WIDTH_MOST` times (a main trail is wider than the branches that join it). */
const TRAIL_WIDTH_PER_DOUBLING = 0.25, TRAIL_WIDTH_MOST = 3;
/** The most of the cover a trail takes (the rest is seed and roots that stay), 0..1. */
const TRAIL_TRODDEN_MOST = 0.97;
/** A segment is drawn from the metres a pixel takes over its half width: at least `TRAIL_SHOWS_PX` pixels. */
const TRAIL_SHOWS_PX = 0.1;
/** The squares about the view whose trails are built: the view grown by this many m. */
const TRAIL_VIEW_MARGIN_M = 200;

/** The squares whose trails the book keeps: the ones most lately in view stay, the rest are built again when they come back. */
const SQUARES_KEPT = 48;
/** A square whose lines were built is built again only once what they are made of has stood changed this long, s. */
export const REBUILD_REST_S = 10;
/** The ms before the book looks again at the squares in view when it had nothing to build, when a build waits for the ground to be read, and when a plan waits for the worker. */
const BOOK_IDLE_MS = 500, BOOK_GROUND_WAIT_MS = 200, BOOK_WORKER_WAIT_MS = 100;
/** The squares in view above which nothing is built: no trail shows so far out, and the paths are the view's of at most `PATH_SQUARES_MOST`. */
const BUILD_SQUARES_MOST = 64;

/** A box of the map, m from its corner: west, north, east, south. */
export type Box = [number, number, number, number];

/** What the book is told of the view: its box and the metres a css pixel takes (lines.ts `sight`). */
export interface Sight { view: Box; mpp: number }

/** A square whose ways are planned (`plan.input` once made): its number, the table it was planned from and what its lines are made of from it. */
interface Planned { k: number; plan: TrailPlan; table: Timetable; inputs: string }

/** One square's lines as the page holds them: the trails drawn now, and those they took the place of; its paths as lines; what they were built from
 * (`trailInputs`) and the tick of the book they were last in view (`TrailBook.tick`). */
interface Held { trails: Trail[]; old: Trail[]; paths: Line[]; inputs: string; used: number }

export class TrailBook {
  private table: Timetable | null = null;
  private held = new Map<number, Held>();
  /** The square whose ways are being planned on the page's thread, the squares planned and waiting for a worker, and those the workers are settling (`stale`: the table's
   * squares changed since). Each is of a table, and of what its lines are made of then. */
  private planning: Planned | null = null;
  private ready: Planned[] = [];
  private solving = new Map<number, { inputs: string; stale: boolean }>();
  private readonly worker = new PathClient();
  /** The count of the book's looks at the view: how lately a square was in view (`Held.used`). */
  private tick = 0;
  /** What each table's squares' lines are built from (`inputsOf`), and the ground's version it was told for. */
  private inputs = new WeakMap<Timetable, Map<number, { ground: number; text: string }>>();
  /** What the lines of a built square would be built from now, and since when (ms) that has stood: a square is built again once it has stood `REBUILD_REST_S`. */
  private pending = new Map<number, { inputs: string; since: number }>();
  private task = 0;
  private version = 0;
  /** The view and the size of a pixel now (none: not drawn yet), and whether the player's hand is off the map. */
  sight: () => Sight | null = () => null;
  resting: () => boolean = () => true;
  /** Called with the box of squares (west, north, east, south, from 0) whose trails were built and show on the ground in view: the plates under them are drawn again. */
  changed: (squares: [number, number, number, number]) => void = () => {};
  /** Given the paths of every square held, whenever a square was built. */
  put: (paths: Line[]) => void = () => {};

  /** The timetable of the groups now (walk-source.ts `walk`): what the trails are built from. */
  use(table: Timetable | null): void {
    if (table === this.table) return;
    this.table = table;
    // (A build under way goes on where the new table has the same slots in its square: its lines would be the same.)
    if (table) {
      if (this.planning && this.inputsOf(table, this.planning.k) !== this.planning.inputs) this.planning = null;
      this.ready = this.ready.filter(r => this.inputsOf(table, r.k) === r.inputs);
      for (const [k, s] of this.solving) if (this.inputsOf(table, k) !== s.inputs) s.stale = true;
    }
    if (table && !this.task) this.task = schedule.next(this.step, Priority.timer);
  }

  /** What the segments' draw read changed since this was last asked (for the marks' decisions to be made again). */
  contents(share: number): string { return `${this.version}:${share.toFixed(2)}`; }

  /** The bindings of the trails (lib/trail.wgsl): the uniforms' vec4s of the trails in the rectangle a draw covers, the count, then each segment's two (see `TRAIL_SEG_VEC4S`); the
   * rectangle is of `px` pixels (device) of the draw of `frame` (field-window.ts `frameOf`: its origin, the metres a pixel of the target and of the screen take, and where its first
   * pixel lies; null: none), so a plate's trails are those of its own place, whatever view it is drawn for. */
  binds(frame: number[] | null, px: [number, number], share: number): Draw['binds'] {
    const u = new Uniforms(1 + TRAIL_SEG_VEC4S * TRAIL_SEGS);
    if (frame) {
      const x0 = frame[0] + frame[4], y0 = frame[1] + frame[5], segs = this.segmentsIn([x0, y0, x0 + px[0] * frame[2], y0 + px[1] * frame[2]], frame[3], share);
      u.vec4(segs.length / (4 * TRAIL_SEG_VEC4S));
      for (let k = 0; k < segs.length; k += 4) u.vec4(...segs.slice(k, k + 4));
    }
    return { [BIND.trails]: u.buffer };
  }

  /** The segments (flat) in `view` seen at `seen` m a pixel, the nearest to its middle first, at most `TRAIL_SEGS`. (`view` is a plate's own rectangle, so no two views of a plate differ.) */
  private segmentsIn(view: Box, seen: number, blend: number): number[] {
    const cx = (view[0] + view[2]) / 2, cy = (view[1] + view[3]) / 2, found: { d: number; v: number[] }[] = [];
    for (const h of this.held.values()) {
      for (const [trails, share] of [[h.trails, h.old.length ? blend : 1], [h.old, 1 - blend]] as [Trail[], number][]) {
        if (share <= 0) continue;
        for (const t of trails) this.cut(t, view, seen, share, cx, cy, found);
      }
    }
    found.sort((a, b) => a.d - b.d);
    return found.slice(0, TRAIL_SEGS).flatMap(f => f.v);
  }

  /** The segments of trail `t` that lie in `view` and are wide enough to show at `seen` m a pixel, into `found`: a trail's line is
   * the points, its segments each with the share `share` of the cover trodden that its wear takes. */
  private cut(t: Trail, view: Box, seen: number, share: number, cx: number, cy: number, found: { d: number; v: number[] }[]): void {
    const half = halfWidthM(t.widthM, t.passes);
    if (half < TRAIL_SHOWS_PX * seen) return;
    const trodden = Math.min(beatenShare(t.passes), TRAIL_TRODDEN_MOST) * share, stream = Math.abs(Math.round(t.points[0][0] * 7 + t.points[0][1] * 13)) % 997;
    let along = 0;
    for (let i = 1; i < t.points.length; i++) {
      const a = t.points[i - 1], b = t.points[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]), reach = half * 3;
      if (Math.max(a[0], b[0]) + reach >= view[0] && Math.min(a[0], b[0]) - reach <= view[2] && Math.max(a[1], b[1]) + reach >= view[1] && Math.min(a[1], b[1]) - reach <= view[3]) {
        found.push({ d: Math.hypot((a[0] + b[0]) / 2 - cx, (a[1] + b[1]) / 2 - cy), v: [a[0], a[1], b[0], b[1], half, trodden, stream, along] });
      }
      along += len;
    }
  }

  /** One slice of the build, then the next as a task of the schedule: a slice builds for `TRAIL_WORK_MS` ms, none while the player's hand is on the map. */
  private step = (): void => {
    this.task = 0;
    const sight = this.sight();
    if (!this.table) return;
    const wait = !this.resting() ? BOOK_IDLE_MS : sight ? this.work(this.table, sight) : BOOK_IDLE_MS;
    this.task = wait === 0 ? schedule.next(this.step, Priority.timer) : schedule.after(wait, this.step, Priority.timer);
  };

  /** Work for `TRAIL_WORK_MS` ms on the page's thread: the ways of the square of `sight` nearest the middle of the view that has no lines of this table (or whose
   * lines have been due again for `REBUILD_REST_S`), planned a group at a time; the plan goes to the worker when it is free (`arrived` takes the answer), and the
   * next square is planned while it settles. The ms to wait before the next slice: 0 while a plan goes on. */
  private work(table: Timetable, sight: Sight): number {
    this.tick++;
    // (One plan goes out a slice: a job's new tiles are copied to its worker as it is sent.)
    if (this.ready.length && this.worker.free) return this.send(this.ready[0]) ? (this.ready.shift(), 0) : BOOK_GROUND_WAIT_MS;
    if (!this.planning) {
      if (this.ready.length >= this.worker.size) return BOOK_WORKER_WAIT_MS;
      const next = this.nextSquare(table, sight);
      if (next < 0) return this.ready.length || this.solving.size ? BOOK_WORKER_WAIT_MS : BOOK_IDLE_MS;
      this.planning = { k: next, plan: table.trailPlan(next % table.w, Math.floor(next / table.w)), table, inputs: this.inputsOf(table, next) };
    }
    const { plan } = this.planning;
    const planned = timed('path plan', () => plan.step(TRAIL_WORK_MS));
    if (!planned) return plan.stalled ? BOOK_GROUND_WAIT_MS : 0;
    this.ready.push(this.planning);
    this.planning = null;
    return 0;
  }

  /** Give the plan to an idle worker; false while the ground around its square is not read. */
  private send({ k, plan, table, inputs }: Planned): boolean {
    const shot = table.shot(k % table.w, Math.floor(k / table.w));
    if (!shot) return false;
    this.solving.set(k, { inputs, stale: false });
    this.worker.post(k % table.w, Math.floor(k / table.w), table.cellM, shot, plan.input!, made => this.arrived(k, table.w, made));
    return true;
  }

  /** The worker settled square `k`: its trails and paths are held (the ones before stay as the old, till the new fade in) unless the square's slots changed meanwhile. */
  private arrived(k: number, w: number, made: SquareTrails | null): void {
    const solved = this.solving.get(k);
    this.solving.delete(k);
    if (!solved || solved.stale) return;
    const kept = this.held.get(k), trails = made?.trails ?? [];
    this.held.set(k, { trails, old: kept ? kept.trails : [], paths: pathLines(k % w, Math.floor(k / w), made?.paths ?? []), inputs: solved.inputs, used: this.tick });
    this.pending.delete(k);
    this.forget();
    // (In the order of the squares, not of the workers' ending: the lines are laid the same whichever ends first.)
    const squares = [...this.held.entries()].sort((a, b) => a[0] - b[0]);
    this.put(squares.flatMap(([, h]) => h.paths));
    const sight = this.sight();
    if (sight && this.showsIn([trails, kept?.trails ?? []], sight)) { this.version++; this.changed([k % w, Math.floor(k / w), (k % w) + 1, Math.floor(k / w) + 1]); }
  }

  /** Whether some segment of `sets` of trails lies in the view and is wide enough to show at its pixel. */
  private showsIn(sets: Trail[][], sight: Sight): boolean {
    const found: { d: number; v: number[] }[] = [];
    for (const trails of sets) for (const t of trails) this.cut(t, sight.view, sight.mpp, 1, 0, 0, found);
    return found.length > 0;
  }

  /** The squares (west, north, east, south, from 0) the view grown by `margin` m covers. */
  private squaresOf(table: Timetable, view: Box, margin: number): Box {
    const side = table.cellM, floor = (v: number): number => Math.max(Math.floor(v / side), 0);
    return [floor(view[0] - margin), floor(view[1] - margin), floor(view[2] + margin), floor(view[3] + margin)];
  }

  /** The nearest to the middle of the view of the squares it covers (grown by `TRAIL_VIEW_MARGIN_M`) that hold takers and whose lines are not built from `table`'s
   * slots (or were built from others and the table's have stood `REBUILD_REST_S`), whose paths are wanted (few squares in view) or whose trails could show at
   * `mpp` m a pixel (the widest of its bodies' trails at its widest); or -1. */
  private nextSquare(table: Timetable, { view, mpp }: Sight): number {
    const side = table.cellM, cx = (view[0] + view[2]) / 2, cy = (view[1] + view[3]) / 2, now = performance.now(), inView = ((view[2] - view[0]) * (view[3] - view[1])) / (side * side);
    if (inView > BUILD_SQUARES_MOST) return -1;
    const paths = inView <= PATH_SQUARES_MOST;
    let best = -1, near = Infinity;
    const [x0, y0, x1, y1] = this.squaresOf(table, view, TRAIL_VIEW_MARGIN_M);
    for (let sy = y0; sy <= y1; sy++) for (let sx = x0; sx <= x1; sx++) {
      const k = sy * table.w + sx, slots = table.table.bySquare.get(k), kept = this.held.get(k);
      if (kept) kept.used = this.tick;
      if (sx >= table.w || !slots) continue;
      const inputs = this.inputsOf(table, k);
      if (kept?.inputs === inputs || this.solving.has(k) || this.ready.some(r => r.k === k) || this.planning?.k === k) { if (kept?.inputs === inputs) this.pending.delete(k); continue; }
      if (kept && !this.rested(k, inputs, now)) continue;
      if (!paths && halfWidthM(bodyWidthM({ lengthM: Math.max(...slots.map(q => q.adultM)) }), Infinity) < TRAIL_SHOWS_PX * mpp) continue;
      const d = Math.hypot((sx + 0.5) * side - cx, (sy + 0.5) * side - cy);
      if (d < near) { near = d; best = k; }
    }
    return best;
  }

  /** Whether the lines of the built square `k` have been due again, from `inputs`, for `REBUILD_REST_S` (the time starts when the inputs last changed). */
  private rested(k: number, inputs: string, now: number): boolean {
    const was = this.pending.get(k);
    if (!was || was.inputs !== inputs) { this.pending.set(k, { inputs, since: now }); return false; }
    return now - was.since >= REBUILD_REST_S * 1000;
  }

  /** What the lines of square `k` of `table` are built from (`trailInputs`), kept for the table while the ground's changes (`Timetable.ground`) are the same. */
  private inputsOf(table: Timetable, k: number): string {
    let of = this.inputs.get(table);
    if (!of) this.inputs.set(table, (of = new Map()));
    const ground = table.ground, kept = of.get(k);
    if (kept && kept.ground === ground) return kept.text;
    const text = trailInputs(table.table.bySquare.get(k) ?? [], ground);
    of.set(k, { ground, text });
    return text;
  }

  /** Let go of the squares held beyond `SQUARES_KEPT`, the ones longest out of view first. */
  private forget(): void {
    if (this.held.size <= SQUARES_KEPT) return;
    const order = [...this.held.entries()].sort((a, b) => a[1].used - b[1].used);
    for (const [k] of order.slice(0, this.held.size - SQUARES_KEPT)) { this.held.delete(k); this.pending.delete(k); }
  }
}

/** The half width, m, a trail of bodies `widthM` m wide takes on the ground as it carries `passes` passes a year. */
const halfWidthM = (widthM: number, passes: number): number =>
  (widthM / 2) * Math.min(1 + TRAIL_WIDTH_PER_DOUBLING * Math.log2(Math.max(passes / TRAIL_SHOWS, 1)), TRAIL_WIDTH_MOST);
