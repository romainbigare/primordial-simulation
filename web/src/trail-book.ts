// The trails in view, for the ground's draw (shaders/lib/trail.wgsl): each square in view has its trails built (walk-trails.ts) from the
// groups of the timetable now, in slices of a few ms a draw, and handed to the GPU as the segments of those in view (`uniforms`, in
// the uniforms of `Fire`). A square's trails are built again when what they are made of changes (walk-trails.ts `trailInputs`: its kinds, and its members to a fifth), not at every frame of the takers, and fade from the old to the new over
// the way the frames fade (between.ts `share`). The slow layer: the trails are as old as the month the takers are, not the real clock's.
import { TRAIL_SHOWS, trailInputs, type Trail, type TrailBuild } from './walk-trails';
import { TRAIL_SEGS } from './fire';
import { between } from './between';
import { beatenShare, bodyWidthM } from './walk-nav-law';
import type { Timetable } from './walk-timetable';

/** The vec4s a segment takes in the uniforms (its ends; its half width, cover trodden, stream and metres along). */
const TRAIL_SEG_VEC4S = 2;
/** With the Animals panel's trails on, a trail is drawn in its animal's colour at this opacity, at least this many css px wide, and kept if its box lies within this many px of the view. */
const TRAIL_LINE_ALPHA = 0.85, TRAIL_LINE_MIN_PX = 2, TRAIL_LINE_MARGIN_PX = 40;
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

/** One square's trails as the page holds them: the set drawn now, and the set it took the place of; what they were built from
 * (`trailInputs`), the tick of the book they were last in view (`TrailBook.tick`) and the animal that wears them most. */
interface Held { trails: Trail[]; old: Trail[]; inputs: string; used: number; animal: number }

export class TrailBook {
  private table: Timetable | null = null;
  private held = new Map<number, Held>();
  private build: { k: number; b: TrailBuild; table: Timetable; inputs: string } | null = null;
  /** The count of the book's builds begun and squares seen in view: how lately a square was in view (`Held.used`). */
  private tick = 0;
  /** What each table's squares' trails are built from (`inputsOf`). */
  private inputs = new WeakMap<Timetable, Map<number, string>>();
  /** The ground's view (m from the map's corner: west, north, east, south) and the metres a pixel of it takes, as last drawn. */
  private view: [number, number, number, number] | null = null;
  private seen = Infinity;
  private version = 0;
  /** Called when a square's trails are built and show on the ground in view (it is to be drawn again), and when the building goes on
   * (the next draw does more). */
  changed: () => void = () => {};
  more: () => void = () => {};

  /** The timetable of the groups now (creatures.ts `walk`): what the trails are built from. */
  use(table: Timetable | null): void {
    if (table === this.table) return;
    this.table = table;
    // (A build under way goes on where the new table has the same slots in its square: its trails would be the same.)
    if (this.build && table && this.inputsOf(table, this.build.k) !== this.build.inputs) this.build = null;
  }

  /** Draw the trails in view on `ctx` (css px) over a map whose square of `cellM` m takes `s` css px with its corner at (`ox`, `oy`): each square's
   * trails in the colour of the animal that wears it most (`colour`), a trail as wide as its bodies and at least `LINE_MIN_PX`. A line
   * shows at any scale, so the squares in view are built whatever their trails' width; true while some are still to build. */
  draw(ctx: CanvasRenderingContext2D, ox: number, oy: number, s: number, cellM: number, W: number, H: number, colour: (animal: number) => string): boolean {
    const mpp = cellM / s, building = this.work([-ox * mpp, -oy * mpp, (W - ox) * mpp, (H - oy) * mpp], 0);
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.globalAlpha = TRAIL_LINE_ALPHA;
    for (const h of this.held.values()) {
      ctx.strokeStyle = colour(h.animal);
      for (const t of h.trails) {
        ctx.lineWidth = Math.max(t.widthM / mpp, TRAIL_LINE_MIN_PX);
        const xy = t.points.map(p => [ox + (p[0] / cellM) * s, oy + (p[1] / cellM) * s]), m = TRAIL_LINE_MARGIN_PX;
        // (A trail whose box meets the view is drawn; the canvas clips the rest.)
        if (Math.max(...xy.map(p => p[0])) < -m || Math.min(...xy.map(p => p[0])) > W + m || Math.max(...xy.map(p => p[1])) < -m || Math.min(...xy.map(p => p[1])) > H + m) continue;
        ctx.beginPath();
        xy.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
        ctx.stroke();
      }
    }
    ctx.restore();
    return building;
  }

  /** What the segments' draw read changed since this was last asked (for the marks' decisions to be made again). */
  contents(): string { return `${this.version}:${between.now().share.toFixed(2)}`; }

  /** The uniforms' vec4s of the trails in view: the count, then each segment's two (see `TRAIL_SEG_VEC4S`); the view is the rectangle
   * of `px` pixels (device) of the draw of `frame` (field-window.ts `frameOf`: its origin, the metres a pixel of the target and of the
   * screen take, and where its first pixel lies). */
  uniforms(frame: number[], px: [number, number]): number[] {
    const x0 = frame[0] + frame[4], y0 = frame[1] + frame[5], x1 = x0 + px[0] * frame[2], y1 = y0 + px[1] * frame[2];
    this.view = [x0, y0, x1, y1];
    this.seen = frame[3];
    this.work(this.view, this.seen);
    const segs = this.segmentsIn(this.view, frame[3]), out = [segs.length / (4 * TRAIL_SEG_VEC4S), 0, 0, 0];
    return out.concat(segs);
  }

  /** The segments (flat) in `view` seen at `seen` m a pixel, the nearest to its middle first, at most `TRAIL_SEGS`. */
  private segmentsIn(view: [number, number, number, number], seen: number): number[] {
    const cx = (view[0] + view[2]) / 2, cy = (view[1] + view[3]) / 2, found: { d: number; v: number[] }[] = [];
    for (const h of this.held.values()) {
      for (const [trails, share] of [[h.trails, h.old.length ? between.now().share : 1], [h.old, 1 - between.now().share]] as [Trail[], number][]) {
        if (share <= 0) continue;
        for (const t of trails) this.cut(t, view, seen, share, cx, cy, found);
      }
    }
    found.sort((a, b) => a.d - b.d);
    return found.slice(0, TRAIL_SEGS).flatMap(f => f.v);
  }

  /** The segments of trail `t` that lie in `view` and are wide enough to show at `seen` m a pixel, into `found`: a trail's line is
   * the points, its segments each with the share `share` of the cover trodden that its wear takes. */
  private cut(t: Trail, view: [number, number, number, number], seen: number, share: number, cx: number, cy: number, found: { d: number; v: number[] }[]): void {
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

  /** Build for `TRAIL_WORK_MS` ms: the square of `view` nearest its middle that has no trails of this table and whose trails could show
   * at `seen` m a pixel, one at a time; true while it builds (not waiting on the ground). The ground is drawn again only for a square
   * whose trails show in its own view: far off, a body's trail is less than a pixel wide and the picture would not change. */
  private work(view: [number, number, number, number], seen: number): boolean {
    const table = this.table;
    if (!table) return false;
    this.tick++;
    const next = this.nextSquare(table, view, seen);
    if (!this.build) {
      if (next < 0) return false;
      this.build = { k: next, b: table.trailBuild(next % table.w, Math.floor(next / table.w)), table, inputs: this.inputsOf(table, next) };
    }
    if (!this.build.b.step(TRAIL_WORK_MS)) { if (!this.build.b.stalled) this.more(); return !this.build.b.stalled; }
    const { k, b, inputs } = this.build, kept = this.held.get(k), held = { trails: b.result!.trails, old: kept ? kept.trails : [], inputs, used: this.tick, animal: b.result!.animal };
    this.held.set(k, held);
    this.build = null;
    this.forget();
    if (this.view && [held.trails, held.old].some(trails => this.showsIn(trails, this.view!, this.seen))) { this.version++; this.changed(); } else this.more();
    return true;
  }

  /** Whether some segment of `trails` lies in `view` and is wide enough to show at `seen` m a pixel. */
  private showsIn(trails: Trail[], view: [number, number, number, number], seen: number): boolean {
    const found: { d: number; v: number[] }[] = [];
    for (const t of trails) this.cut(t, view, seen, 1, 0, 0, found);
    return found.length > 0;
  }

  /** The nearest to the middle of the view of the squares it covers (grown by `TRAIL_VIEW_MARGIN_M`) whose trails are not built from `table`'s
   * slots of the square, and could show at `seen` m a pixel (the widest of its bodies' trails at its widest), or -1. */
  private nextSquare(table: Timetable, view: [number, number, number, number], seen: number): number {
    const side = table.cellM, cx = (view[0] + view[2]) / 2, cy = (view[1] + view[3]) / 2;
    let best = -1, near = Infinity;
    const x0 = Math.max(Math.floor((view[0] - TRAIL_VIEW_MARGIN_M) / side), 0), x1 = Math.floor((view[2] + TRAIL_VIEW_MARGIN_M) / side);
    const y0 = Math.max(Math.floor((view[1] - TRAIL_VIEW_MARGIN_M) / side), 0), y1 = Math.floor((view[3] + TRAIL_VIEW_MARGIN_M) / side);
    for (let sy = y0; sy <= y1; sy++) for (let sx = x0; sx <= x1; sx++) {
      const k = sy * table.w + sx;
      const slots = table.table.bySquare.get(k);
      const kept = this.held.get(k);
      if (kept) kept.used = this.tick;
      if (sx >= table.w || !slots || kept?.inputs === this.inputsOf(table, k)) continue;
      if (halfWidthM(bodyWidthM({ lengthM: Math.max(...slots.map(q => q.adultM)) }), Infinity) < TRAIL_SHOWS_PX * seen) continue;
      const d = Math.hypot((sx + 0.5) * side - cx, (sy + 0.5) * side - cy);
      if (d < near) { near = d; best = k; }
    }
    return best;
  }

  /** What the trails of square `k` of `table` are built from (`trailInputs`), kept for the table. */
  private inputsOf(table: Timetable, k: number): string {
    let of = this.inputs.get(table);
    if (!of) this.inputs.set(table, (of = new Map()));
    let text = of.get(k);
    if (text === undefined) of.set(k, (text = trailInputs(table.table.bySquare.get(k) ?? [])));
    return text;
  }

  /** Let go of the squares held beyond `SQUARES_KEPT`, the ones longest out of view first. */
  private forget(): void {
    if (this.held.size <= SQUARES_KEPT) return;
    const order = [...this.held.entries()].sort((a, b) => a[1].used - b[1].used);
    for (const [k] of order.slice(0, this.held.size - SQUARES_KEPT)) this.held.delete(k);
  }
}

/** The half width, m, a trail of bodies `widthM` m wide takes on the ground as it carries `passes` passes a year. */
const halfWidthM = (widthM: number, passes: number): number =>
  (widthM / 2) * Math.min(1 + TRAIL_WIDTH_PER_DOUBLING * Math.log2(Math.max(passes / TRAIL_SHOWS, 1)), TRAIL_WIDTH_MOST);

/** The one book of the page's trails. */
export const trailBook = new TrailBook();
