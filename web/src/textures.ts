// The plant cover on the GPU (vegetation.ts): the kinds' table and the field (canopy.ts `Kinds`), and how strongly each
// lattice of marks shows at a scale. The live map's ground draws the field where the marks take too few pixels
// (web/shaders/lib/cover_field.wgsl, `fieldBinds`); before the map, each mark in view is decided once, a texel a cell
// in textures of four bytes a texel (web/shaders/marks.wgsl, `decide`), and a draw of web/shaders/cover.wgsl draws the
// marks over the map (`draw`), each plant standing up from its foot, drawn from its rendered model.
// Each lattice lies fixed in the world, one mark a cell, so the marks hold while the camera moves, and a pan or a zoom
// shows them at once.
import { BOOK, timed } from './cost';
import { Draw, Format, Gpu, Pass, Texture, Uniforms, notMade } from './gpu';
import { Kinds, half, patchLayer } from './canopy';
import { BOX_STEPS, BOX_STEPS_FELLED, FELL_REACH, LATTICES, REACH, ROWS_MOST } from './lattices';
import { groundDetail } from './detail';
import { between } from './between';
import { Laid } from './kinds_before';
import { SquareSet } from './square-set';
import { BIND, PLANES_DOWN, STAND, STANDS } from './layout';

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
  kept: { key: string; detail: Texture; decided: Draw['binds'] } | null = null;

  /** The textures are let go. */
  drop(gpu: Gpu): void {
    [...this.words, ...(this.reach ? [this.reach] : [])].forEach(t => gpu.drop(t));
    this.words = []; this.reach = null; this.kept = null;
  }
}

/** The cover on the GPU: the kinds' table and the field, sent once a frame of the world. */
export class CoverMarks {
  private kinds: Kinds | null = null;
  /** The kinds of the frame before (the latest frame's before it turned), which the marks blend from (kinds_before.ts). */
  private before: Kinds | null = null;
  private tableTex: Texture | null = null;
  private fieldTex: Texture | null = null;
  /** The field as the GPU takes it, 16-bit floats: the latest frame's layers, then the frame before's (kept from frame to
   * frame: the GPU's copy after a lost context). */
  private halves: Uint16Array | null = null;
  /** The kinds' table laid against the frame before as the GPU takes it (kinds_before.ts), and the squares whose numbers
   * the GPU does not hold as they are: those of the kinds set since it was sent, and (`period`) those the latest kinds
   * differ from the frame before in, which the frame before's numbers laid next to them change by when it turns. */
  private laid = new Laid();
  private stale = new SquareSet();
  private period = new SquareSet();
  private due = false;
  /** The frame the cover was last set for (`between.frames`), and whether the latest field is to become the frame before
   * when it is next sent (a frame arrived since). */
  private frameSeen = -1;
  private turnDue = false;
  /** The textures the marks of a picture drawn in one go are decided into (a plate's are its own, `decide`). */
  private readonly own = new MarkSet();
  /** Whether the marks can be drawn: the rendered models they are drawn from are loaded and the programs that decide
   * and draw them are made (`decide`); till then no lattice shows as marks, and the ground draws all the cover as its
   * field, as it does far away. */
  private made = false;
  /** How many times the cover was set (`set`). */
  private version = 0;

  /** `alpha`: how strongly the cover covers the map. */
  constructor(private alpha: number) {}

  /** The cover of the latest frame (none: no cover is drawn). */
  get cover(): Kinds | null { return this.kinds; }

  /** Read the cover from `k`; none: no cover is drawn. */
  set(k: Kinds | null): void {
    const turned = this.frameSeen !== between.frames;
    // (The same kinds, none turned since: nothing changed.)
    if (!turned && k !== null && k === this.kinds) return;
    if (turned) { this.before = this.kinds; this.stale.add(this.before ? this.period.list() : null); this.period.clear(); }
    const same = k !== null && this.kinds !== null && k.w === this.kinds.w && k.h === this.kinds.h;
    this.stale.add(same ? k.fresh : null);
    this.period.add(same ? k.fresh : null);
    this.kinds = k;
    this.due = true;
    this.version++;
    this.turnDue ||= turned;
    this.frameSeen = between.frames;
  }

  /** Of each lattice, 1 where a pixel of the screen takes `mpp` m and its widest marks take enough pixels to show as
   * things (each shows by its own width, lib/mark.wgsl `decide`), else 0: none of its marks is drawn. */
  private shown(mpp: number): number[] {
    return LATTICES.map((_, l) => (this.made && (this.kinds?.widest[l] ?? 0) >= CROWN_LEAST_PX * mpp ? 1 : 0));
  }

  /** Send what waits to the GPU. */
  private upload(gpu: Gpu): void {
    if (!this.due && this.fieldTex) return;
    const k = this.kinds, w = k?.w ?? 1, h = k?.h ?? 1, tw = 2 * (k?.cols ?? 1) * w, th = Math.min(k?.planes.count ?? 1, PLANES_DOWN) * h, layers = k?.field.layers ?? patchLayer(1);
    if (this.fieldTex?.w !== w || this.fieldTex.h !== h || this.fieldTex.layers !== 2 * layers || this.tableTex?.w !== tw || this.tableTex.h !== th) {
      if (this.tableTex) gpu.drop(this.tableTex);
      if (this.fieldTex) gpu.drop(this.fieldTex);
      this.tableTex = gpu.texture('cover', tw, th, 'rgba32float');
      this.fieldTex = gpu.texture('cover', w, h, 'rgba16float', 2 * layers);
      this.stale.add(null);
    }
    if (k) {
      // The kinds' table of the latest frame, then that of the frame before beside it (mark_kinds.wgsl `kind`): the rows of the
      // texture the squares that changed lie in.
      const squares = this.stale.list(), rows = timed(BOOK.month.coverLay, () => this.laid.lay(this.before, k, squares)), planes = Math.min(k.planes.count, PLANES_DOWN);
      timed(BOOK.month.coverWrite, () => {
        if (rows === null || 2 * (rows[1] - rows[0] + 1) > h) gpu.write(this.tableTex!, this.laid.sheet);
        else if (rows[1] >= rows[0]) for (let p = 0; p < planes; p++) gpu.writeBox(this.tableTex!, this.laid.sheet, [0, p * h + rows[0], tw, rows[1] - rows[0] + 1]);
      });
      // The frame before lies after the latest's layers (cover_layers.wgsl `field_layers`): the latest as it was where a frame
      // arrived since, else as it stood; the latest itself where there was none.
      const d = k.field.data, was = this.halves, fresh = was?.length === 2 * d.length;
      const whole = fresh ? was : new Uint16Array(2 * d.length);
      timed(BOOK.month.coverHalf, () => {
        if (fresh && this.turnDue) whole.copyWithin(d.length, 0, d.length);
        if (!fresh || squares === null) for (let i = 0; i < d.length; i++) whole[i] = half(d[i]);
        else for (const i of squares) for (let l = 0; l < layers; l++) for (let c = 0; c < 4; c++) whole[4 * (l * w * h + i) + c] = half(d[4 * (l * w * h + i) + c]);
        if (!fresh) whole.copyWithin(d.length, 0, d.length);
      });
      this.halves = whole;
      timed(BOOK.month.coverWrite, () => gpu.write(this.fieldTex!, whole));
    }
    this.stale.clear();
    this.turnDue = false;
    this.due = false;
  }

  /** The bindings of cover_field.wgsl on `gpu` where a pixel of the screen takes `mpp` m: the field and how it shows. */
  fieldBinds(gpu: Gpu, mpp: number): Draw['binds'] {
    this.upload(gpu);
    // A lattice no square holds is sent with side 0: the field does not read it.
    const u = new Uniforms(LOOK_VEC4S).vec4(...LATTICES.map((a, l) => ((this.kinds?.widest[l] ?? 0) > 0 ? a : 0)), 0).vec4(...this.shown(mpp)).vec4(this.alpha);
    return { [BIND.coverLook]: u.buffer, [BIND.coverFieldTex]: this.fieldTex!, [BIND.coverFieldSampler]: 'mip' };
  }

  /** Decide each mark of draw `m` on `gpu` once, before the map's pass: a texel a cell in view of each lattice that
   * shows, its rows below the last's (web/shaders/marks.wgsl); the bindings the cover draws them with, or null where
   * none shows. None before the rendered models are loaded (the marks
   * are drawn from them), nor before the programs that decide and draw them are made for the map's targets (those not
   * made are added to `waiting`, and made first). Where the last decided were of the same cells, cover and detail, and
   * of what `inputs` says of the live map and of fire (vegetation.ts `decide`), they are kept: the flow's signs, the
   * flames and a fade change none of them. They are decided into the textures of `into`, and are good while no other decision is made into the same. */
  decide(gpu: Gpu, m: Marks, waiting: string[], inputs: string, into: MarkSet = this.own): Draw['binds'] | null {
    // (Till the rendered models are loaded no lattice shows as marks: the field draws all the cover, as it does far
    // away, so the plants never leave bare ground between the far field and the marks.)
    const k = this.kinds, detail = groundDetail(gpu);
    this.made = detail.w > 1;
    if (!k || !this.made || this.shown(m.seenMpp).every(s => s <= 0)) return null;
    const missing = notMade(gpu, ['marks', 'reach', 'cover']);
    waiting.push(...missing);
    this.made = !missing.length;
    if (!this.made) return null;
    const shown = this.shown(m.seenMpp);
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
    const cols = Math.max(...grids.map(g => g.cells.cols)), was = into.words[0];
    if (!was || was.w < cols || was.h < row) {
      into.drop(gpu);
      const made = () => gpu.texture('cover', Math.max(cols, was?.w ?? 0, 1), Math.max(row, was?.h ?? 0, 1), MARKS_FORMAT, 1, 1, true);
      into.words = MARK_BINDINGS.map(made);
      into.reach = made();
    }
    const u = new Uniforms(COVER_VEC4S).vec4(...m.at, m.mpp).vec4(m.seenMpp, m.slope).vec4(...k.walls, k.planes.kinds).vec4(...grids.map(g => g.cells.row));
    grids.forEach(g => u.vec4(...g.frac, g.a, g.rows));
    grids.forEach((_, l) => u.vec4(REACH[l], markMargin(l, felled), l === STANDS && felled ? BOX_STEPS_FELLED : BOX_STEPS));
    grids.forEach(g => u.ivec4(...g.base));
    const binds: Draw['binds'] = { ...m.land, ...this.fieldBinds(gpu, m.seenMpp), [BIND.cover]: u.buffer, [BIND.kinds]: this.tableTex!, [BIND.detailTex]: detail, [BIND.detailSampler]: 'tile' };
    const key = [inputs, this.version, new Uint32Array(u.buffer).join(), shown.join(), m.rect.join()].join('|');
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
