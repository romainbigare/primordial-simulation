// The plant cover on the GPU (vegetation.ts): the kinds' table and the field (canopy.ts `Kinds`), and how strongly each
// lattice of marks shows at a scale. The live map's ground draws the field where the marks take too few pixels
// (web/shaders/lib/cover_field.wgsl, `fieldBinds`); before the map, each mark in view is decided once, a texel a cell
// in textures of four bytes a texel (web/shaders/marks.wgsl, `decide`), and a draw of web/shaders/cover.wgsl draws the
// marks over the map (`draw`), each plant standing up from its foot, drawn from its rendered model.
// Each lattice lies fixed in the world, one mark a cell, so the marks hold while the camera moves, and a pan or a zoom
// shows them at once.
import { BOOK, spend, timed } from './cost';
import { part, type Steps } from './month-stage';
import { Draw, Format, Gpu, Pass, Texture, Uniforms, notMade } from './gpu';
import { Kinds, half, patchLayer } from './canopy';
import { BOX_STEPS, BOX_STEPS_FELLED, FELL_REACH, LATTICES, REACH, ROWS_MOST } from './lattices';
import { groundDetail } from './detail';
import { between } from './between';
import { Laid } from './kinds_before';
import { SquareSet } from './square-set';
import { BIND, PLANES_DOWN, STAND, STANDS } from './layout';
import { Generations } from './generations';

/** The squares a step of the field's 16-bit floats takes (a square's are a few numbers, a square laid takes many times that). */
const HALF_SQUARES_A_STEP = 16;
/** Of the uniforms of cover.wgsl (`Cover`) and of cover_field.wgsl (`CoverLook`), four-wide members. */
const COVER_VEC4S = 4 + 3 * LATTICES.length, LOOK_VEC4S = 3;
/** The cells a pixel looks at about its own along each axis (lib/cells.wgsl `MARK_MARGIN`: the farthest a mark reaches,
 * lattices.ts `REACH`), and one more for a pixel at the draw's far edge. */
export const MARK_SPARE = 1;
/** The cells a pixel looks at about its own along each axis on lattice `l` (cells.wgsl `margin`): the farthest a mark reaches, `REACH`, and on the trees' lattice where trunks lie felled `FELL_REACH`. */
export const markMargin = (l: number, felled: boolean) => (l === STANDS && felled ? FELL_REACH : REACH[l]);
/** The words a mark is kept in, a texture each (lib/cells.wgsl `MARK_WORDS`), and their bindings; and the binding of the
 * cells whose marks reach each cell (lib/cells.wgsl `marks_reach`). */
const MARK_BINDINGS = [BIND.marksKind, BIND.marksShows, BIND.marksSnow, BIND.marksBox];
/** The farthest, m, from the rectangle a draw covers that the ground is read to decide its marks: the cells looked at about it (`markMargin` on the felled trees' lattice,
 * the farthest, `MARK_SPARE`, and the rows a plant stands in, `ROWS_MOST`) of the widest lattice. A draw's ground covers its rectangle grown by it. */
export const MARKS_REACH_M = Math.max(...LATTICES.map((a, l) => (markMargin(l, true) + MARK_SPARE + ROWS_MOST) * a));
/** The format of the textures the marks are decided into (a byte a channel: lib/cells.wgsl `mark_word`). */
const MARKS_FORMAT: Format = 'rgba8unorm';
/** A mark narrower than this many pixels of the screen is not drawn (lib/draw.wgsl `CROWN_PX`): a lattice none of whose
 * marks is as wide is not drawn as marks. */
const CROWN_LEAST_PX = 2.5;

/** A draw of the marks: its rectangle of the target, px; the metres a pixel of the target and of the screen (which the
 * detail drawn is chosen by); the world's point at its corner, m; how many times as steep the map reads the tiles'
 * slope (land.ts `slopeRead`); and the live map's bindings (land.ts `lawBinds`) with fire's (fire.ts `planeBinds`). */
export interface Marks { rect: number[]; mpp: number; seenMpp: number; at: [number, number]; slope: number; land: Draw['binds']; felling: boolean }

/** The textures a set of marks is decided into, one for each of their words, and the texture of the cells whose marks reach each cell, and what the marks in them were decided for
 * (`CoverMarks.decide`) with their bindings: a draw of the same is drawn from them, not decided again. A decision's marks are only as safe as their set: a plate decides its own
 * in a set of its own, so no other decision can take them away before its last slice is drawn. */
export class MarkSet {
  words: Texture[] = [];
  reach: Texture | null = null;
  /** Of each lattice, the cells decided into the words' textures: the row of the textures its cells start at, and how many across and down (`decide`). */
  cells: { row: number; cols: number; rows: number }[] = [];
  kept: { key: string; detail: Texture; decided: Draw['binds'] } | null = null;

  /** The textures are let go. */
  drop(gpu: Gpu): void {
    [...this.words, ...(this.reach ? [this.reach] : [])].forEach(t => gpu.drop(t));
    this.words = []; this.reach = null; this.kept = null;
  }
}

/** What the marks are decided from of the kinds of a generation: of each lattice the tallest plant and the widest mark, the walls' reflectance, how many kinds, and whether trunks lie felled. */
type Facts = Pick<Kinds, 'tallest' | 'widest' | 'walls' | 'felled'> & { kinds: number };
/** One generation of the cover on the card: its kinds' table and its field (the two frames', `halves`), and the numbers of its kinds the marks are decided from (null: no cover). A version
 * names one (`CoverMarks.adopt`) and every plate of the version reads that one alone. */
interface CoverGen { id: number; table: Texture; field: Texture; facts: Facts | null }
/** What a plate reads of the cover, taken once when the plate begins (`CoverMarks.record`): its generation and, of each lattice, whether its marks show (1) or the field draws it (0). */
export interface CoverRecord { gen: CoverGen; shown: number[] }

/** The cover on the GPU: the kinds' table and the field, made into a generation once a version begins on a month's publish. */
export class CoverMarks {
  private kinds: Kinds | null = null;
  /** The kinds of the frame before (the latest frame's before it turned), which the marks blend from (kinds_before.ts). */
  private before: Kinds | null = null;
  /** The generations on the card. */
  private readonly gens = new Generations<CoverGen>();
  /** The field as the GPU takes it, 16-bit floats: the latest frame's layers, then the frame before's (kept from frame to
   * frame: the next frame's field is laid over it, and each generation is written from it). */
  private halves: Uint16Array | null = null;
  /** The kinds' table laid against the frame before as the GPU takes it (kinds_before.ts), and the same being laid for the frame to come (`steps`; the two swap at `set`). */
  private laid = new Laid();
  private spare = new Laid();
  private sparse: Uint16Array | null = null;
  /** The squares the latest kinds differ from the frame before in, which the frame before's numbers laid next to them change by when it turns. */
  private period = new SquareSet();
  /** The frame the cover was last set for (`between.frames`). */
  private frameSeen = -1;
  /** The textures the marks of a picture drawn in one go are decided into (a plate's are its own, `decide`). */
  private readonly own = new MarkSet();

  /** `alpha`: how strongly the cover covers the map. */
  constructor(private alpha: number) {}

  /** The cover of the latest frame (none: no cover is drawn). */
  get cover(): Kinds | null { return this.kinds; }

  /** The steps that lay the cover `k` (none: no cover is drawn) for the GPU, in the spare buffers beside those the GPU is sent from: the table laid against the frame before, the field as
   * 16-bit floats (a step is a square). What they return reads the cover from `k`, the spare buffers becoming those sent: it is called where no other cover was read since the steps began, and
   * in the frame `between.frames` they began in (a frame that arrives lets the steps go). */
  *steps(k: Kinds | null): Steps {
    const turned = this.frameSeen !== between.frames, before = turned ? this.kinds : this.before;
    const same = k !== null && this.kinds !== null && k.w === this.kinds.w && k.h === this.kinds.h;
    // The squares to lay: where the frame turns, those the latest differed from the frame before in, and those k differs from the latest in.
    const squares = new SquareSet();
    if (turned) squares.add(before ? this.period.list() : null);
    squares.add(same ? k.fresh : null);
    const list = squares.list(), spare = this.spare;
    let halves: Uint16Array | null = null;
    if (k) {
      timed(BOOK.stepParts.copy, () => spare.copyFrom(this.laid));
      yield k.w * k.h;
      yield* part(BOOK.stepParts.lay, spare.lay(before, k, list));
      halves = yield* part(BOOK.stepParts.half, this.halve(k, list, turned));
    }
    return () => {
      if (turned) { this.before = this.kinds; this.period.clear(); }
      this.period.add(same ? k.fresh : null);
      this.kinds = k;
      if (halves) { [this.laid, this.spare] = [spare, this.laid]; [this.halves, this.sparse] = [halves, this.halves]; }
      this.gens.published();
      this.frameSeen = between.frames;
    };
  }

  /** The field of `k` as the GPU takes it, 16-bit floats: the latest frame's layers, then the frame before's: the latest as it was where the frame turned, else as it stood; the latest itself where there was none. */
  private *halve(k: Kinds, squares: Uint32Array | null, turned: boolean): Steps<Uint16Array> {
    const d = k.field.data, layers = k.field.layers, w = k.w * k.h, was = this.halves, fresh = was?.length === 2 * d.length;
    const whole = this.sparse?.length === 2 * d.length ? this.sparse : new Uint16Array(2 * d.length);
    if (fresh) whole.set(was!);
    if (fresh && turned) whole.copyWithin(d.length, 0, d.length);
    yield w;
    const each = (i: number) => { for (let l = 0; l < layers; l++) for (let c = 0; c < 4; c++) whole[4 * (l * w + i) + c] = half(d[4 * (l * w + i) + c]); };
    if (!fresh || squares === null) for (let i = 0; i < w; i++) { each(i); if (i % HALF_SQUARES_A_STEP === 0) yield 1; }
    else for (let j = 0; j < squares.length; j++) { each(squares[j]); if (j % HALF_SQUARES_A_STEP === 0) yield 1; }
    if (!fresh) whole.copyWithin(d.length, 0, d.length);
    return whole;
  }

  /** The latest generation of the cover on `gpu`, made where a publish came since the last was (a version begins on it, map-clock.ts): its table's sheet and its field sent whole.
   * Its number. */
  adopt(gpu: Gpu): number {
    return this.gens.adopt(id => {
      const k = this.kinds, w = k?.w ?? 1, h = k?.h ?? 1, tw = 2 * (k?.cols ?? 1) * w, th = Math.min(k?.planes.count ?? 1, PLANES_DOWN) * h, layers = k?.field.layers ?? patchLayer(1);
      const gen: CoverGen = {
        id, table: gpu.texture('cover', tw, th, 'rgba32float'), field: gpu.texture('cover', w, h, 'rgba16float', 2 * layers),
        facts: k && { tallest: [...k.tallest], widest: [...k.widest], walls: k.walls, felled: k.felled, kinds: k.planes.kinds },
      };
      spend(BOOK.generations.cover, 1);
      spend(BOOK.generations.coverBytes, 16 * tw * th + 8 * 2 * layers * w * h);
      spend(BOOK.generations.coverKinds, k?.planes.kinds ?? 0);
      if (k) timed(BOOK.month.coverWrite, () => { gpu.write(gen.table, this.laid.sheet); gpu.write(gen.field, this.halves!); });
      return gen;
    });
  }

  /** Give up the generations but those numbered in `keep` (those of the versions that can still draw plates). */
  release(gpu: Gpu, keep: number[]): void { this.gens.release(keep, g => { gpu.drop(g.table); gpu.drop(g.field); }); }

  /** What a plate of generation `id` reads of the cover where a pixel of the screen takes `mpp` m: of each lattice 1 where its widest marks take enough pixels to show as
   * things (each shows by its own width, lib/mark.wgsl `decide`), else 0 (none of its marks is drawn); null where the generation is not alive. */
  record(id: number, mpp: number): CoverRecord | null {
    const gen = this.gens.get(id);
    return gen && { gen, shown: LATTICES.map((_, l) => ((gen.facts?.widest[l] ?? 0) >= CROWN_LEAST_PX * mpp ? 1 : 0)) };
  }

  /** The bindings of cover_field.wgsl on `gpu` for a plate's `record`: the generation's field and how it shows. */
  fieldBinds(rec: CoverRecord): Draw['binds'] {
    // A lattice no square holds is sent with side 0: the field does not read it.
    const u = new Uniforms(LOOK_VEC4S).vec4(...LATTICES.map((a, l) => ((rec.gen.facts?.widest[l] ?? 0) > 0 ? a : 0)), 0).vec4(...rec.shown).vec4(this.alpha);
    return { [BIND.coverLook]: u.buffer, [BIND.coverFieldTex]: rec.gen.field, [BIND.coverFieldSampler]: 'mip' };
  }

  /** Decide each mark of draw `m` on `gpu` once, before the map's pass: a texel a cell in view of each lattice that
   * shows, its rows below the last's (web/shaders/marks.wgsl); the bindings the cover draws them with, or null where
   * none shows (by the plate's `rec`, taken once: what shows and the generation it reads are the same for every slice of the plate). The rendered models the marks are drawn from and the programs that decide
   * and draw them are made first: those not made are added to `waiting`, which refuses the plate. Where the last decided were of the same cells, cover and detail, and
   * of what `inputs` says of the live map and of fire (vegetation.ts `decide`), they are kept: the flow's signs, the
   * flames and a fade change none of them. They are decided into the textures of `into`, and are good while no other decision is made into the same. */
  decide(gpu: Gpu, m: Marks, rec: CoverRecord, waiting: string[], inputs: string, into: MarkSet = this.own): Draw['binds'] | null {
    const k = rec.gen.facts, shown = rec.shown, detail = groundDetail(gpu);
    if (!k || shown.every(s => s <= 0)) return null;
    const missing = notMade(gpu, ['marks', 'reach', 'cover']);
    if (detail.w <= 1) missing.push('detail');
    waiting.push(...missing);
    if (missing.length) return null;
    const size = [m.rect[2] * m.mpp, m.rect[3] * m.mpp];
    // Each lattice's cell at the draw's corner, split into its whole number and its fraction in double precision, so
    // the GPU's single precision only counts the cells across the view.
    // (Trunks lie felled where the core laid them, and where a flood's course breaks trees as it runs.)
    const felled = k.felled || m.felling;
    let row = 0;
    const grids = LATTICES.map((a, l) => {
      const g = [m.at[0] / a, m.at[1] / a], frac = g.map(v => v - Math.floor(v));
      const rows = Math.min(Math.max(Math.ceil((STAND * k.tallest[l]) / a) - REACH[l], 0), ROWS_MOST);
      // The cells about the view's: from `MARK_MARGIN` before its first to the rows a plant stands in past its last.
      const span = (c: number, n: number) => (shown[l] > 0 ? Math.floor(frac[c] + size[c] / a) + 1 + 2 * markMargin(l, felled) + MARK_SPARE + n : 0);
      const cells = { cols: span(0, 0), rows: span(1, rows), row };
      row += cells.rows;
      return { a, base: g.map(Math.floor), frac, rows, cells };
    });
    into.cells = grids.map(g => g.cells);
    const cols = Math.max(...grids.map(g => g.cells.cols)), was = into.words[0];
    if (!was || was.w < cols || was.h < row) {
      into.drop(gpu);
      const made = () => gpu.texture('cover', Math.max(cols, was?.w ?? 0, 1), Math.max(row, was?.h ?? 0, 1), MARKS_FORMAT, 1, 1, true);
      into.words = MARK_BINDINGS.map(made);
      into.reach = made();
    }
    const u = new Uniforms(COVER_VEC4S).vec4(...m.at, m.mpp).vec4(m.seenMpp, m.slope).vec4(...k.walls, k.kinds).vec4(...grids.map(g => g.cells.row));
    grids.forEach(g => u.vec4(...g.frac, g.a, g.rows));
    grids.forEach((_, l) => u.vec4(REACH[l], markMargin(l, felled), l === STANDS && felled ? BOX_STEPS_FELLED : BOX_STEPS));
    grids.forEach(g => u.ivec4(...g.base));
    const binds: Draw['binds'] = { ...m.land, ...this.fieldBinds(rec), [BIND.cover]: u.buffer, [BIND.kinds]: rec.gen.table, [BIND.detailTex]: detail, [BIND.detailSampler]: 'tile' };
    const key = [inputs, rec.gen.id, new Uint32Array(u.buffer).join(), shown.join(), m.rect.join()].join('|');
    if (into.kept?.key === key && into.kept.detail === detail && into.words[0] === was) return { ...binds, ...into.kept.decided };
    // The marks' four words at once, a texture each, then from them the cells whose marks reach each cell
    // (web/shaders/reach.wgsl).
    const cellsOf = (p: Pass, name: string, drawn: Draw['binds']) => {
      for (const g of grids) if (g.cells.rows > 0) p.draw(name, { rect: [0, g.cells.row, g.cells.cols, g.cells.rows], binds: drawn }, false);
      p.end();
    };
    cellsOf(gpu.pass(into.words), 'marks', binds);
    const decided = { ...binds, ...Object.fromEntries(MARK_BINDINGS.map((b, word) => [b, into.words[word]])) };
    cellsOf(gpu.pass(into.reach!), 'reach', decided);
    into.kept = { key, detail, decided: { ...Object.fromEntries(MARK_BINDINGS.map((b, word) => [b, into.words[word]])), [BIND.marksReach]: into.reach! } };
    return { ...decided, [BIND.marksReach]: into.reach! };
  }

  /** Draw marks `m` in pass `p`, which has the cover's targets (live-pass.ts), as `decided` (what `decide` gave) says. */
  draw(p: Pass, m: Marks, decided: Draw['binds']): void { p.draw('cover', { rect: m.rect, binds: decided }, true); }
}
