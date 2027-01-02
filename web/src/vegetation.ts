// Vegetation: the plant cover of the live map at its real size (handover 10.3, 10.4), plant by plant where a plant takes
// a few pixels and as a field of the same colours in the ground where it takes less. Of each square the core sends its
// kinds of cover with each frame (view/src/stands.rs); canopy.ts sets them out on three lattices of marks, and the GPU
// draws them at every frame (textures.ts, web/shaders/cover.wgsl, web/shaders/lib/cover_field.wgsl), so a pan, a zoom
// or a new frame shows them at once. A tape's map holds only totals per square and draws the cover in its ground's
// colours (colour.wgsl).
import type { PlateAt } from './plate-grid';
import { World } from './data';
import type { Kinds } from './canopy';
import type { KindsShot } from './season';
import { CoverMaker } from './cover-made';
import { mapShadowRun } from './sun';
import { part, type Steps } from './month-stage';
import { BOOK } from './cost';
import type { CellTable } from './cell-table';
import { CoverMarks, type CoverRecord, Marks } from './textures';
import { type Decide, type Deciding, decideSome, decidingOf } from './deciding';
import { Draw, Gpu, Pass, Texture, notMade } from './gpu';
import { groundDetail } from './detail';
import { type Grid, type Squares } from './plate-grid';
import { BLOCK_CELLS, BIND, TILE_TEXELS } from './layout';
import { LATTICES } from './lattices';
import { type TileAt, TreeTiles, blocksRead, cellsOver, mapCells, tileGround, tileSquares, tilesOf, TILE_CELLS } from './tree-tiles';
import { placeKey } from './plate-store';
import type { Moment } from './between';
import type { GpuLayer } from './map-types';
import type { Land } from './land';
import type { Page } from './ground-types';
import type { Fire } from './fire';
import type { TrailBook } from './trail-book';
import type { BlowBook, Blow } from './blow-book';
import { frameOf, sceneSeed } from './field-window';

/** How strongly the marks cover the map, so its hill shading still shows through them (the field in the ground is lit
 * by it). */
export const COVER_ALPHA = 0.85;

/** A view the cover's marks are drawn for (`Vegetation.prepare`): the map's corner (css px), a square's css px, the target's pixels and the screen's a css px, the
 * view's size (css px), the part of the target drawn (x, y, w, h px), the page of ground tiles it is drawn from, the moment of the world it is drawn at, what the plate reads of the cover (`record`), the generation of the live map's
 * month it reads, and the plates' grid with the version the plate is of: whether a tile made for a version is behind it (`behind`, map-plan.ts), and the rank of a tile (what is given up from the slots first). */
export interface CoverView {
  /** The marks of blows of the version the draw is of. */
  blows: readonly Blow[];
  /** Whether a ground tile may be drawn from (plate-draw.ts `groundFor`). */
  ground: (t: PlateAt) => boolean;
  ox: number; oy: number; s: number; d: number; seen: number; W: number; H: number; clip?: number[]; page: Page; moment: Moment; cover: CoverRecord; land: number;
  trees: { grid: Grid; version: number; aside: boolean; behind: (squares: Squares, madeFor: number) => boolean; rankOf: (t: TileAt) => number };
}
/** The marks `Vegetation.prepare` prepared: what the draw is of, the bindings it is drawn with, and the rectangles of the trees' tiles still to decide for it (`Decide`; none where they all are). */
export interface CoverDraw { marks: Marks; binds: NonNullable<Draw['binds']>; todo: Decide[] }

/** The cover of a frame made, with the map it is of. */
export interface FrameCover { map: { w: number; h: number; cellM: number } | null; read: () => void }

/** The cover over the live map: what it reads (`set`), decided and drawn by the GPU for each plate (plate-draw.ts). */
export class Vegetation implements GpuLayer {
  private marks = new CoverMarks(COVER_ALPHA);
  /** The trees' tiles: the marks of every plate and level, decided once for a version. */
  readonly tiles = new TreeTiles();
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
    const m = w.meta, run = mapShadowRun(table.sun);
    return { map: { w: m.w, h: m.h, cellM: m.cell_m }, read: yield* this.marks.steps(yield* part(BOOK.stepParts.make, this.maker.steps(m, table, t.kind_row, t.walls, run)), sceneSeed(m.seed)) };
  }

  /** Read the cover from what `steps` made. */
  set(made: FrameCover): void {
    if (made.map) { this.cellM = made.map.cellM; this.mapW = made.map.w; this.mapH = made.map.h; }
    made.read();
  }

  /** The cover of the latest frame (none: no cover is drawn), and the clock's frame it was published for. */
  cover(): Kinds | null { return this.marks.cover; }
  coverFrame(): number { return this.marks.frame; }

  /** What the season reads of the kinds generation `gen` was made of (null: not alive, or no cover). */
  shot(gen: number): KindsShot | null { return this.marks.shot(gen); }

  /** The latest generation of the cover on `gpu`, made once a month's publish came (a version begins on it): its number (`CoverMarks.adopt`). */
  adopt(gpu: Gpu): number { return this.marks.adopt(gpu); }

  /** Whether `patch` can lay the latest publish into the generation `from` (`CoverMarks.patchable`). */
  patchable(from: number): boolean { return this.marks.patchable(from); }

  /** A generation made from `from` with the squares `squares` as the latest publish has them (`CoverMarks.patch`). */
  patch(gpu: Gpu, from: number, squares: Uint32Array): number { return this.marks.patch(gpu, from, squares); }

  /** Give up the generations of the cover but those numbered in `keep`. */
  release(gpu: Gpu, keep: number[]): void { this.marks.release(gpu, keep); }

  /** What a plate of generation `gen` reads of the cover, a square taking `s` css px and a css px `seen` px of the screen, taken once when it begins (null: the generation is not alive). */
  record(gen: number, s: number, seen: number): CoverRecord | null { return this.marks.record(gen, this.cellM / (s * seen)); }

  /** The bindings the live map's ground draws the cover's field with (cover_field.wgsl), as a plate's `record` says. */
  under(rec: CoverRecord): Draw['binds'] { return this.marks.fieldBinds(rec); }

  /** The tiles a plate over the squares `rect`, its texel `mpp` m, of the cover `rec`, reads (none where no lattice shows at its texel or the generation holds no cover). */
  treesRead(g: Grid, rect: Squares, mpp: number, rec: CoverRecord): TileAt[] {
    return LATTICES.flatMap((_, l) => (rec.shown[l] > 0 ? tilesOf(l, ...this.cellRange(l, [rect[0] * g.map.cell_m, rect[1] * g.map.cell_m], [rect[2] * g.map.cell_m, rect[3] * g.map.cell_m], mpp), mapCells(g, l)) : []));
  }

  /** The cells of lattice `l` a draw from `from` to `to` m, a pixel of `mpp` m, reads: those it touches, and those its pixels' size touches about them (so that a pixel of any size finds the marks that reach it). */
  private cellRange(l: number, from: number[], to: number[], mpp: number): [[number, number], [number, number]] {
    const grow = Math.ceil(mpp / LATTICES[l]);
    return [cellsOver(l, from[0], to[0], grow), cellsOver(l, from[1], to[1], grow)];
  }

  /** Prepare the marks of the cover on a map whose corner is at (`ox`, `oy`) and whose square takes `s` css px, `d` px of the
   * target and `seen` px of the screen a css px, in a view `W` x `H` css px of which only the part `clip` of the target
   * (x, y, w, h px) is drawn where given, with fire as it stands at the moment `v.moment` says, before
   * the map's pass, adding to `waiting` the programs it goes without: the tiles of the trees it reads (taken from the slots where not kept for the version), and what is still to decide of them (`todo`: the blocks of the cells
   * it reads, which no plate decided yet). What it returns (null: no cover is drawn) is drawn by `drawDecided` once `todo` is done. */
  prepare(gpu: Gpu, v: CoverView, waiting: string[]): CoverDraw | null {
    const { ox, oy, s, d, seen, W, H } = v, rec = v.cover, k = rec.gen.facts, g = v.trees.grid, land = this.land;
    if (!land || !k || rec.shown.every(x => x <= 0)) return null;
    const missing = notMade(gpu, ['marks', 'reach', 'cover']), detail = groundDetail(gpu);
    if (detail.w <= 1) missing.push('detail');
    waiting.push(...missing);
    const laws = land.lawBinds(gpu, v.page, v.moment, v.land);
    if (missing.length || !laws) return null;
    const mpp = this.cellM / s, c = v.clip ?? [0, 0, Infinity, Infinity];
    // The map's part of the view inside the clip, on the whole device pixels its ground is drawn on (map-drawing.ts `drawMap`: copies meet there), so each
    // pixel is written by one copy's draw.
    const x0 = Math.max(Math.round(Math.max(ox, 0) * d), c[0]), y0 = Math.max(Math.round(Math.max(oy, 0) * d), c[1]);
    const x1 = Math.min(Math.round(Math.min(ox + this.mapW * s, W) * d), c[0] + c[2]), y1 = Math.min(Math.round(Math.min(oy + this.mapH * s, H) * d), c[1] + c[3]);
    if (x1 <= x0 || y1 <= y0) return null;
    const live = (frame: number[], rect: readonly number[]) => ({ ...this.fire.planeBinds(gpu, true, v.moment), ...this.trails.binds(frame, rect), ...this.blows.binds(v.blows, frame, rect) });
    const marks: Marks = { rect: [x0, y0, x1 - x0, y1 - y0], mpp: mpp / d, seenMpp: mpp / seen, at: [(x0 / d - ox) * mpp, (y0 / d - oy) * mpp], slope: land.slopeRead(v.page.depth), land: {} };
    const frame = frameOf(ox * d, oy * d, mpp / d, mpp / seen), size = [marks.rect[2] * marks.mpp, marks.rect[3] * marks.mpp];
    marks.land = { ...laws, ...live(frame, marks.rect) };
    // The tiles each shown lattice reads (at most two across and down), taken from the slots, and the blocks of them the draw reads.
    const reads = LATTICES.map((_, l) => {
      if (rec.shown[l] <= 0) return null;
      const [cx, cy] = this.cellRange(l, [marks.at[0], marks.at[1]], [marks.at[0] + size[0], marks.at[1] + size[1]], marks.seenMpp);
      return { cx, cy, tiles: tilesOf(l, cx, cy, mapCells(g, l)) };
    });
    const keep = new Set(reads.flatMap(r => r?.tiles.map(placeKey) ?? [])), rankOf = (t: TileAt) => (keep.has(placeKey(t)) ? -Infinity : v.trees.rankOf(t));
    const felled = k.felled, table: number[][] = [], todo: Decide[] = [], atlas = this.tiles.atlas(gpu);
    const words = Object.fromEntries([BIND.marksKind, BIND.marksShows, BIND.marksFire, BIND.marksBox].map((b, w) => [b, atlas.words[w]]));
    for (const read of reads) {
      if (!read || !read.tiles.length) { table.push([0, 0, 0, 0], [-1, -1, -1, -1]); continue; }
      const first = [Math.min(...read.tiles.map(t => t.x)), Math.min(...read.tiles.map(t => t.y))], slots = [-1, -1, -1, -1];
      let bits = 0;
      for (const t of read.tiles) {
        const slot = this.tiles.slot(t, v.trees.version, was => v.trees.behind(tileSquares(g, t), this.tiles.store.slot(was)!.version), rankOf, felled, v.trees.aside ? v.trees.rankOf : null);
        if (slot === null) { waiting.push('trees slot'); return null; }
        const n = (t.y - first[1]) * 2 + (t.x - first[0]);
        if (n > 3) throw new Error('a draw reads more than two tiles of the trees across');
        slots[n] = slot;
        if (this.tiles.felled(slot)) bits |= 1 << n;
        const blocks = blocksRead(t, read.cx, read.cy);
        if (!blocks) continue;
        const rects = [...this.tiles.missing(slot, 'marks', blocks.marks), ...this.tiles.missing(slot, 'reach', blocks.reach)];
        if (!rects.length) continue;
        const own = this.tileBinds(gpu, v, t, slot, detail, live);
        if (!own) return null;
        todo.push(...rects.map(r => ({ pass: r.pass, rect: r.rect, binds: r.pass === 'marks' ? own : { ...own, ...words }, landed: r.landed })));
      }
      table.push([first[0], first[1], 0, bits], slots);
    }
    const binds = this.marks.drawBinds(marks, rec, table, detail);
    return binds && { marks, binds: { ...binds, ...words, [BIND.marksReach]: atlas.reach }, todo };
  }

  /** The bindings that decide blocks of tile `t` in `slot`: its own corner, over the ground the plates of its depth read (the page of its ground tiles), the fire and the prints as they stand over it. Null where its ground is not on the card. */
  private tileBinds(gpu: Gpu, v: CoverView, t: TileAt, slot: number, detail: Texture, live: (frame: number[], rect: readonly number[]) => Draw['binds']): Draw['binds'] | null {
    const land = this.land!, g = v.trees.grid, ground = tileGround(g, t);
    if (!ground.tiles.every(v.ground)) return null;
    this.tiles.store.slot(slot)!.ground = ground.tiles;
    const page = land.tiles.pageFor(ground.tiles[0].depth, ground.rect), laws = land.lawBinds(gpu, page, v.moment, v.land, slot);
    if (!laws) return null;
    const a = LATTICES[t.depth], cell: [number, number] = [t.x * TILE_CELLS, t.y * TILE_CELLS];
    return this.marks.tileBinds(v.cover, t.depth, cell, this.tiles.origin(slot), this.tiles.felled(slot), land.slopeRead(page.depth), { ...laws, ...live(frameOf(-(cell[0] - BLOCK_CELLS), -(cell[1] - BLOCK_CELLS), a, a), [0, 0, TILE_TEXELS, TILE_TEXELS]) }, detail);
  }

  /** Decide up to `limit` cells of `deciding` (deciding.ts `decideSome`). The cells decided. */
  decideSome(gpu: Gpu, deciding: Deciding, limit: number): number { return decideSome(gpu, deciding, limit); }

  /** The decision of the rectangles `todo` of a plate's draws (deciding.ts `decidingOf`). */
  decidingOf(gpu: Gpu, todo: Decide[]): Deciding { return decidingOf(todo, this.tiles.atlas(gpu)); }

  /** Draw the marks `draw` made in pass `p`, which has the targets of the cover (live-pass.ts `cover`). */
  drawDecided(p: Pass, draw: CoverDraw): void { this.marks.draw(p, draw.marks, draw.binds); }
}
