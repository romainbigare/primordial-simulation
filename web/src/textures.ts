// The plant cover on the GPU (vegetation.ts): the kinds' table and the field (canopy.ts `Kinds`), and how strongly each
// lattice of marks shows at a scale. The live map's ground draws the field where the marks take too few pixels
// (web/shaders/lib/cover_field.wgsl, `fieldBinds`); the marks are decided once for a version into the trees' tiles, a texel a cell in textures of
// four bytes a texel (tree-tiles.ts, web/shaders/marks.wgsl, `tileBinds`), and a draw of web/shaders/cover.wgsl draws the
// marks over the map (`draw`, its uniform `drawUniform`), each plant standing up from its foot, drawn from its rendered model.
// Each lattice lies fixed in the world, one mark a cell, so the marks hold while the camera moves, and a pan or a zoom
// shows them at once.
import { BOOK, spend, timed } from './cost';
import { part, type Steps } from './month-stage';
import { Draw, Gpu, Pass, Texture, Uniforms } from './gpu';
import { Kinds, half, patchLayer } from './canopy';
import { BOX_STEPS, BOX_STEPS_FELLED, LATTICES, REACH, ROWS_MOST, markMargin } from './lattices';
import { between } from './between';
import { Laid } from './kinds_before';
import { SquareSet } from './square-set';
import { BIND, CROWN_FIRST_PX, PLANES_DOWN, STAND, STANDS } from './layout';
import { FieldUploads } from './texture-changes';
import { Generations } from './generations';
import { type KindsShot, kindsShot, patchedShot } from './season';
import { type Block, relayered, takeSquares } from './gen-patch';

/** The squares a step of the field's 16-bit floats takes (a square's are a few numbers, a square laid takes many times that). */
const HALF_SQUARES_A_STEP = 16;
/** Of the uniforms of cover.wgsl (`Cover`) and of cover_field.wgsl (`CoverLook`), four-wide members. */
const COVER_VEC4S = 4 + 5 * LATTICES.length, LOOK_VEC4S = 3;
/** A draw of the marks: its rectangle of the target, px; the metres a pixel of the target and of the screen (which the
 * detail drawn is chosen by); the world's point at its corner, m; how many times as steep the map reads the tiles'
 * slope (land.ts `slopeRead`); and the live map's bindings (land.ts `lawBinds`) with fire's (fire.ts `planeBinds`). */
export interface Marks { rect: number[]; mpp: number; seenMpp: number; at: [number, number]; slope: number; land: Draw['binds'] }

/** What the marks are decided from of the kinds of a generation: of each lattice the tallest plant and the widest mark, the walls' reflectance, how many kinds, and whether trunks lie felled. */
type Facts = Pick<Kinds, 'tallest' | 'widest' | 'walls' | 'felled'> & { kinds: number };
/** One generation of the cover on the card: its kinds' table and its field (the two frames', `halves`), and the numbers of its kinds the marks are decided from (null: no cover). A version
 * names one (`CoverMarks.adopt`) and every plate of the version reads that one alone. */
interface CoverGen { id: number; seed: number; table: Texture; field: Texture; facts: Facts | null; shot: KindsShot | null }
/** What a plate reads of the cover, taken once when the plate begins (`CoverMarks.record`): its generation and, of each lattice, whether its marks show (1) or the field draws it (0). */
export interface CoverRecord { gen: CoverGen; shown: number[] }

/** The cover on the GPU: the kinds' table and the field, made into a generation once a version begins on a month's publish. */
export class CoverMarks {
  private kinds: Kinds | null = null;
  /** The kinds of the frame before (the latest frame's before it turned), which the marks blend from (kinds_before.ts). */
  private before: Kinds | null = null;
  /** The generations on the card. */
  private readonly gens = new Generations<CoverGen>();
  private readonly sheets = new FieldUploads('cover', 'rgba32float');
  private readonly fields = new FieldUploads('cover', 'rgba16float');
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
  /** `alpha`: how strongly the cover covers the map. */
  private seed = 0;

  constructor(private alpha: number) {}

  /** The cover of the latest frame (none: no cover is drawn), and the clock's frame it was published for (`between.frames`). */
  get cover(): Kinds | null { return this.kinds; }
  get frame(): number { return this.frameSeen; }

  /** What the season reads of the kinds generation `id` was made of (null: not alive, or no cover). */
  shot(id: number): KindsShot | null { return this.gens.get(id)?.shot ?? null; }

  /** The steps that lay the cover `k` (none: no cover is drawn) for the GPU, in the spare buffers beside those the GPU is sent from: the table laid against the frame before, the field as
   * 16-bit floats (a step is a square). What they return reads the cover from `k`, the spare buffers becoming those sent: it is called where no other cover was read since the steps began, and
   * in the frame `between.frames` they began in (a frame that arrives lets the steps go). */
  *steps(k: Kinds | null, seed = 0): Steps {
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
      this.seed = seed;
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

  /** The latest generation of the cover on `gpu`, made where a publish came since the last was (a version begins on it, map-clock.ts): only changed texels of retired textures need to be sent.
   * Its number. */
  adopt(gpu: Gpu): number {
    return this.gens.adopt(id => {
      const k = this.kinds, w = k?.w ?? 1, h = k?.h ?? 1, tw = 2 * (k?.cols ?? 1) * w, th = Math.min(k?.planes.count ?? 1, PLANES_DOWN) * h, layers = k?.field.layers ?? patchLayer(1);
      const { table, field } = timed(BOOK.month.coverWrite, () => ({
        table: this.sheets.write(gpu, tw, th, k ? this.laid.sheet : null),
        field: this.fields.write(gpu, w, h, k ? this.halves : null, 2 * layers),
      }));
      const gen: CoverGen = {
        id, table, field, seed: this.seed,
        facts: k && { tallest: [...k.tallest], widest: [...k.widest], walls: k.walls, felled: k.felled, kinds: k.planes.kinds }, shot: k && kindsShot(k),
      };
      spend(BOOK.generations.cover, 1);
      spend(BOOK.generations.coverBytes, 16 * tw * th + 8 * 2 * layers * w * h);
      spend(BOOK.generations.coverKinds, k?.planes.kinds ?? 0);
      return gen;
    });
  }

  /** Whether the latest publish can be laid into the generation `from`: the same kinds on the same map, or no cover in either. Throws where that generation is not alive. */
  patchable(from: number): boolean {
    if (!from) return false;
    const gen = this.gens.get(from), k = this.kinds;
    if (!gen) throw new Error(`no generation ${from} of the cover`);
    if (!k || !gen.facts) return !k && !gen.facts;
    return gen.facts.kinds === k.planes.kinds && gen.table.w === 2 * k.cols * k.w && gen.field.w === k.w && gen.field.h === k.h;
  }

  /** A generation made from the generation `from` (`patchable`), which reads the squares `squares` as the cover of the latest publish has them (the rest as `from` has them): what a version of places draws. Only the
   * texels that differ from a retired texture are sent. Its number. */
  patch(gpu: Gpu, from: number, squares: Uint32Array): number {
    const gen = this.gens.get(from)!, k = this.kinds;
    if (!k) return from;
    return this.gens.derive(id => {
      const { w, h } = k, tw = gen.table.w, th = gen.table.h, was = gen.field.layers / 2, layers = Math.max(was, k.field.layers), n = 4 * w * h;
      const made = timed(BOOK.month.coverWrite, () => {
        const sheet = (this.sheets.copyOf(gen.table) as Float32Array).slice(), field = relayered(this.fields.copyOf(gen.field) as Uint16Array, n, was, layers);
        const planes: Block[] = [];
        for (let y = 0; y < th; y += h) for (let x = 0; x < tw; x += w) planes.push({ at: y * tw + x, stride: tw });
        takeSquares(sheet, this.laid.sheet, planes, w, squares);
        const latest = relayered(this.halves!, n, k.field.layers, layers);
        takeSquares(field, latest, Array.from({ length: 2 * layers }, (_, l) => ({ at: l * w * h, stride: w })), w, squares);
        return { table: this.sheets.write(gpu, tw, th, sheet), field: this.fields.write(gpu, w, h, field, 2 * layers) };
      });
      const most = (a: number[], b: number[]) => a.map((v, i) => Math.max(v, b[i])), facts = gen.facts!;
      spend(BOOK.generations.cover, 1);
      return {
        id, ...made, seed: this.seed,
        facts: { tallest: most(facts.tallest, k.tallest), widest: most(facts.widest, k.widest), walls: k.walls, felled: facts.felled || k.felled, kinds: facts.kinds },
        shot: patchedShot(gen.shot!, kindsShot(k), squares),
      };
    });
  }

  /** Give up the generations but those numbered in `keep` (those of the versions that can still draw plates). */
  release(gpu: Gpu, keep: number[]): void {
    this.gens.release(keep, g => { this.sheets.retire(gpu, g.table); this.fields.retire(gpu, g.field); });
    this.sheets.trim(gpu, keep.length);
    this.fields.trim(gpu, keep.length);
  }

  /** What a plate of generation `id` reads of the cover where a pixel of the screen takes `mpp` m: of each lattice 1 where its widest marks take enough pixels to show as
   * things (each shows by its own width, lib/mark.wgsl `decide`), else 0 (none of its marks is drawn); null where the generation is not alive. */
  record(id: number, mpp: number): CoverRecord | null {
    const gen = this.gens.get(id);
    return gen && { gen, shown: LATTICES.map((_, l) => ((gen.facts?.widest[l] ?? 0) >= CROWN_FIRST_PX * mpp ? 1 : 0)) };
  }

  /** The bindings of cover_field.wgsl on `gpu` for a plate's `record`: the generation's field and how it shows. */
  fieldBinds(rec: CoverRecord): Draw['binds'] {
    // A lattice no square holds is sent with side 0: the field does not read it.
    const u = new Uniforms(LOOK_VEC4S).vec4(...LATTICES.map((a, l) => ((rec.gen.facts?.widest[l] ?? 0) > 0 ? a : 0)), 0).vec4(...rec.shown).vec4(this.alpha, rec.gen.seed);
    return { [BIND.coverLook]: u.buffer, [BIND.coverFieldTex]: rec.gen.field, [BIND.coverFieldSampler]: 'mip' };
  }

  /** What a lattice's cells are at a point of the map, m: the whole number and the fraction of its cell there (in double precision, so the GPU's single precision only counts the cells across a draw), its side,
   * and the rows south of a pixel a plant on it may stand in (lib/cells.wgsl `Cover.grid`). */
  private cells(k: Facts, at: [number, number]) {
    return LATTICES.map((a, l) => {
      const g = [at[0] / a, at[1] / a], base = g.map(Math.floor);
      return { a, base, frac: g.map((v, c) => v - base[c]), rows: Math.min(Math.max(Math.ceil((STAND * k.tallest[l]) / a) - REACH[l], 0), ROWS_MOST) };
    });
  }

  /** The uniform of lib/cells.wgsl `Cover` for a draw of the marks (`draw`) or a decision of a block of a tile (`tileBinds`): the point of the map at its corner and the metres a pixel takes, the tile it decides (`here`: the first
   * texel of its slot, whether trunks lie felled in it, its lattice; none for a draw), the cells at the corner of each lattice and the tiles a draw reads (`tiles`: of each lattice its first tile's column and row, which of the
   * four from it hold felled trunks, and their slots, -1 for none). */
  private uniform(k: Facts, at: [number, number], mpp: number, seen: [number, number], here: number[], base: ReturnType<CoverMarks['cells']>, tiles: number[][]): Uniforms {
    const u = new Uniforms(COVER_VEC4S).vec4(...at, mpp).vec4(...seen).vec4(...k.walls, k.kinds).ivec4(...here);
    base.forEach(g => u.vec4(...g.frac, g.a, g.rows));
    LATTICES.forEach((_, l) => u.vec4(REACH[l], markMargin(l, true), BOX_STEPS, l === STANDS ? BOX_STEPS_FELLED : BOX_STEPS));
    base.forEach(g => u.ivec4(...g.base));
    tiles.forEach(t => u.ivec4(...t));
    return u;
  }

  /** The bindings of a draw of the marks `m` for plate record `rec` (cover.wgsl): its uniform, with `tiles`, the table of the tiles it reads (`tableOf`), the kinds' table, the ground's detail and the live map's. Null where the generation has no cover. */
  drawBinds(m: Marks, rec: CoverRecord, tiles: number[][], detail: Texture): Draw['binds'] | null {
    const k = rec.gen.facts;
    if (!k) return null;
    const u = this.uniform(k, m.at, m.mpp, [m.seenMpp, m.slope], [0, 0, 0, 0], this.cells(k, m.at), tiles);
    return { ...m.land, ...this.fieldBinds(rec), [BIND.cover]: u.buffer, [BIND.kinds]: rec.gen.table, [BIND.detailTex]: detail, [BIND.detailSampler]: 'tile' };
  }

  /** The bindings of a decision of blocks of the tile of lattice `l` whose first cell is (`cx`, `cy`) and whose slot starts at texel `origin` of the atlas: the tile's corner is its first cell's (the map's point `at`,
   * m), decided at the detail of its own cell (`seen`: lib/mark_foot.wgsl reads the ground by it), over the live map's ground (`land`, of the page of the ground the tile reads). */
  tileBinds(rec: CoverRecord, l: number, cell: [number, number], origin: [number, number], felled: boolean, slope: number, land: Draw['binds'], detail: Texture): Draw['binds'] | null {
    const k = rec.gen.facts;
    if (!k) return null;
    const a = LATTICES[l], at: [number, number] = [cell[0] * a, cell[1] * a], base = this.cells(k, at);
    base[l] = { ...base[l], base: [...cell], frac: [0, 0] };
    const u = this.uniform(k, at, a, [a, slope], [...origin, felled ? 1 : 0, l], base, LATTICES.flatMap(() => [[0, 0, 0, 0], [-1, -1, -1, -1]]));
    return { ...land, ...this.fieldBinds(rec), [BIND.cover]: u.buffer, [BIND.kinds]: rec.gen.table, [BIND.detailTex]: detail, [BIND.detailSampler]: 'tile' };
  }

  /** Draw marks `m` in pass `p`, which has the cover's targets (live-pass.ts), as `binds` (`drawBinds`, with the atlas's textures) say. */
  draw(p: Pass, m: Marks, binds: Draw['binds']): void { p.draw('cover', { rect: m.rect, binds }, true); }
}
