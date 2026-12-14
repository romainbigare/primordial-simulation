// Vegetation: the plant cover of the live map at its real size (handover 10.3, 10.4), plant by plant where a plant takes
// a few pixels and as a field of the same colours in the ground where it takes less. Of each square the core sends its
// kinds of cover with each frame (view/src/stands.rs); canopy.ts sets them out on three lattices of marks, and the GPU
// draws them at every frame (textures.ts, web/shaders/cover.wgsl, web/shaders/lib/cover_field.wgsl), so a pan, a zoom
// or a new frame shows them at once. A tape's map holds only totals per square and draws the cover in its ground's
// colours (colour.wgsl).
import { World } from './data';
import type { Kinds } from './canopy';
import { CoverMaker } from './cover-made';
import { shadowRun } from './sun';
import { part, type Steps } from './month-stage';
import { BOOK } from './cost';
import type { CellTable } from './cell-table';
import { cooling } from './style';
import { CoverMarks, type CoverRecord, MarkSet, Marks } from './textures';
import { type Deciding, decideSome } from './deciding';
import { Draw, Gpu, Pass } from './gpu';
import type { Moment } from './between';
import type { GpuLayer } from './map-types';
import type { Land } from './land';
import type { Page } from './ground-types';
import type { Fire } from './fire';
import type { TrailBook } from './trail-book';
import type { BlowBook } from './blow-book';
import { frameOf } from './field-window';

/** How strongly the marks cover the map, so its hill shading still shows through them (the field in the ground is lit
 * by it). */
export const COVER_ALPHA = 0.85;

/** A view the cover's marks are decided for (`Vegetation.decide`): the map's corner (css px), a square's css px, the target's pixels and the screen's a css px, the
 * view's size (css px), the part of the target drawn (x, y, w, h px), the page of ground tiles it is drawn from, the textures the marks are decided into (a plate's own; none: the cover's), the moment of the world it is drawn at what the plate reads of the cover (`record`) and the generation of the live map's month it reads. */
export interface CoverView { ox: number; oy: number; s: number; d: number; seen: number; W: number; H: number; clip?: number[]; page: Page; into?: MarkSet; moment: Moment; cover: CoverRecord; land: number }
/** The marks `Vegetation.decide` prepared: what the draw is of, the bindings it is drawn with, and the cells still to decide (null: all are, kept from the last decision). */
export interface CoverDecision { marks: Marks; binds: NonNullable<Draw['binds']>; deciding: Deciding | null }

/** The cover of a frame made, with the map it is of. */
export interface FrameCover { map: { w: number; h: number; cellM: number } | null; read: () => void }

/** The cover over the live map: what it reads (`set`), decided and drawn by the GPU for each plate (plate-draw.ts). */
export class Vegetation implements GpuLayer {
  private marks = new CoverMarks(COVER_ALPHA);
  private maker = new CoverMaker();
  private cellM = 1;
  private mapW = 0;
  private mapH = 0;
  /** The live map, whose laws mask each mark at its foot (none: a tape's map, no cover drawn over it). */
  land: Land | null = null;

  /** `fire`: what fire left on the live map, which scorches the plants on a fresh scar (fire.wgsl `scorched`). */
  constructor(private fire: Fire, private trails: TrailBook, private blows: BlowBook) {}

  /** The steps that make the kinds of world `w` from its table `table` (view/src/table.rs), or none (another view than the earth's, or a
   * tape): what they return is the cover and the map's size, as `set` takes them. */
  *steps(w: World | null, table: CellTable | null): Steps<FrameCover> {
    const t = w?.meta.tiles;
    if (!w || !table || !t) return { map: null, read: yield* this.marks.steps(null) };
    const m = w.meta, falling = cooling(m.frames[0].year, (m.lat_north + m.lat_south) / 2), run = shadowRun(table.sun);
    return { map: { w: m.w, h: m.h, cellM: m.cell_m }, read: yield* this.marks.steps(yield* part(BOOK.stepParts.make, this.maker.steps(m.w, m.h, table, t.kind_row, t.walls, falling, run))) };
  }

  /** Read the cover from what `steps` made. */
  set(made: FrameCover): void {
    if (made.map) { this.cellM = made.map.cellM; this.mapW = made.map.w; this.mapH = made.map.h; }
    made.read();
  }

  /** The cover of the frame shown (none: no cover is drawn). */
  cover(): Kinds | null { return this.marks.cover; }

  /** The latest generation of the cover on `gpu`, made once a month's publish came (a version begins on it): its number (`CoverMarks.adopt`). */
  adopt(gpu: Gpu): number { return this.marks.adopt(gpu); }

  /** Give up the generations of the cover but those numbered in `keep`. */
  release(gpu: Gpu, keep: number[]): void { this.marks.release(gpu, keep); }

  /** What a plate of generation `gen` reads of the cover, a square taking `s` css px and a css px `seen` px of the screen, taken once when it begins (null: the generation is not alive). */
  record(gen: number, s: number, seen: number): CoverRecord | null { return this.marks.record(gen, this.cellM / (s * seen)); }

  /** The bindings the live map's ground draws the cover's field with (cover_field.wgsl), as a plate's `record` says. */
  under(rec: CoverRecord): Draw['binds'] { return this.marks.fieldBinds(rec); }

  /** Decide the marks of the cover on a map whose corner is at (`ox`, `oy`) and whose square takes `s` css px, `d` px of the
   * target and `seen` px of the screen a css px, in a view `W` x `H` css px of which only the part `clip` of the target
   * (x, y, w, h px) is drawn where given, reading the ground from `page` (`GroundTiles.pageFor`; by default the view's), with fire as it stands at the moment `v.moment` says, before
   * the map's pass, adding to `waiting` the programs it goes without (textures.ts `decide`): decided again only where
   * what they read changed. What it returns (null: no cover is drawn) is drawn by `drawDecided`, before another decision is made. */
  decide(gpu: Gpu, v: CoverView, waiting: string[]): CoverDecision | null {
    const { ox, oy, s, d, seen, W, H } = v, laws = this.land?.lawBinds(gpu, v.page, v.moment, v.land);
    if (!laws) return null;
    const mpp = this.cellM / s;
    // The map's part of the view, on whole device pixels, inside the clip: only the marks of the cells drawn are
    // decided, with those of the cells about them whose marks reach into them (textures.ts `MARK_MARGIN`).
    const c = v.clip ?? [0, 0, Infinity, Infinity];
    const x0 = Math.max(Math.floor(Math.max(ox, 0) * d), c[0]), y0 = Math.max(Math.floor(Math.max(oy, 0) * d), c[1]);
    const x1 = Math.min(Math.ceil(Math.min(ox + this.mapW * s, W) * d), c[0] + c[2]), y1 = Math.min(Math.ceil(Math.min(oy + this.mapH * s, H) * d), c[1] + c[3]);
    if (x1 <= x0 || y1 <= y0) return null;
    const fire = { ...this.fire.planeBinds(gpu, true, v.moment), ...this.trails.binds(frameOf(ox * d, oy * d, mpp / d, mpp / seen), [W * d, H * d], v.moment.share), ...this.blows.binds(frameOf(ox * d, oy * d, mpp / d, mpp / seen), [W * d, H * d], v.moment.share) };
    const marks: Marks = { rect: [x0, y0, x1 - x0, y1 - y0], mpp: mpp / d, seenMpp: mpp / seen, at: [(x0 / d - ox) * mpp, (y0 / d - oy) * mpp], slope: this.land!.slopeRead(v.page.depth), land: { ...laws, ...fire }, felling: this.land!.felling.on };
    const decided = this.marks.decide(gpu, marks, v.cover, waiting, [this.land!.contents(v.moment, v.land), this.fire.contents(v.moment), this.trails.contents(v.moment.share), this.blows.contents(v.moment.share)].join('|'), v.into);
    return decided ? { marks, binds: decided.binds, deciding: decided.deciding } : null;
  }

  /** Decide up to `limit` cells of the marks `decision` holds (deciding.ts `decideSome`). The cells decided. */
  decideSome(gpu: Gpu, decision: CoverDecision, limit: number): number { return decision.deciding ? decideSome(gpu, decision.deciding, limit) : 0; }

  /** Draw the marks `decision` made in pass `p`, which has the targets of the cover (live-pass.ts `cover`). */
  drawDecided(p: Pass, decision: CoverDecision): void { this.marks.draw(p, decision.marks, decision.binds); }
}
