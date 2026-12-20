// The cover of each frame of the live world (canopy.ts `Kinds`), made from the cells' table (cell-table.ts) in buffers that
// are kept and laid over again, so a frame costs no new arrays: three sets, the frame shown, the frame before (the marks
// blend between them, textures.ts) and the one being made, which becomes the frame shown at the last step. A stage let go
// half made leaves the two others whole. A square is made again only where its cell changed since its set was last made;
// the rest of its numbers are those the set holds.
import { seaLevel, type CellTable } from './cell-table';
import type { Steps } from './month-stage';
import { autumnAt, type Rgb } from './style';
import { latOf, type Meta, YEAR_MONTHS } from './data';
import { Kinds, STOOD, Sheet, layoutOf, makeSquare, patchLayer, patched } from './canopy';
import { PATCHES } from './layout';
import { LATTICES } from './lattices';

/** The sets of buffers: the cover shown, the cover before it and the one being made. */
const SETS = 3;

/** A set of buffers, and what it was made for: the table and its version, the version its month before was of (`since`: what a kind draws in leaf depends on both months, canopy.ts `drawnLeft`), the month, shadows' run and melting point. */
interface Made { sheet: Sheet; layers: number; table: CellTable; version: number; since: number; month: number; run: number; melt: number; sea: number }

export class CoverMaker {
  private sets: (Made | null)[] = new Array(SETS).fill(null);
  /** The set the last kinds were made in, and those kinds. */
  private last: { made: Made; kinds: Kinds; slot: number } | null = null;

  /** The kinds of the table `t` of a map `w` x `h` squares, the cover's walls `walls`
   * and the shadows' run `run` (sun.ts `shadowRun`): those made before where `t` and the run are as they were. A step is a square made (yields 1); nothing of the set shown or
   * of the kinds last made is taken up before the last step, so a stage that is let go leaves them whole, and the set it was making is made again. */
  *steps(meta: Meta, t: CellTable, kindRow: number, walls: Rgb, run: number): Steps<Kinds> {
    const { w, h } = meta, month = Math.round(meta.frames[0].year * YEAR_MONTHS) % YEAR_MONTHS, sea = seaLevel(t.levels);
    const same = (m: Made) => m.month === month && m.table === t && m.run === run && m.melt === t.melt && m.sea === sea;
    if (this.last && same(this.last.made) && this.last.made.version === t.version && this.last.kinds.w === w && this.last.kinds.h === h) return this.last.kinds;
    const n = w * h, kinds = t.kinds, { P, cols, down, texel } = layoutOf(w, h, kinds);
    const layers = patchLayer(patched(t, n) ? PATCHES : 1);
    const slot = ((this.last?.slot ?? -1) + 1) % SETS, held = this.sets[slot];
    const fits = held !== null && held.sheet.w === w && held.sheet.n === n && held.sheet.P.kinds === kinds && held.layers === layers;
    // The kinds of the month before (none: the first, or of another map), which what a kind draws in leaf is made against (canopy.ts `drawnLeft`).
    const prior = this.last && this.last.made.table === t && this.last.kinds.w === w && this.last.kinds.h === h && this.last.kinds.planes.kinds === kinds ? this.last : null;
    const autumn = Float32Array.from({ length: h }, (_, y) => autumnAt(month, latOf(meta, y)));
    const latitude = Float32Array.from({ length: h }, (_, y) => latOf(meta, y));
    const made: Made = fits ? held : { sheet: sheetOf({ t, kindRow, walls, run, autumn, latitude, sea, before: null, P, n, w, cols, down, texel, layers }), layers, table: t, version: -1, since: -1, month, run, melt: t.melt, sea };
    // The squares to make again: those of the cells changed since this set's month before was made (what a kind draws in leaf depends on its
    // cell's rows of two months), all where it is new or was made for another table.
    const squares = fits && same(made) ? t.squaresChanged(made.since - 1) : null;
    Object.assign(made.sheet, { t, kindRow, walls, run, autumn, latitude, sea, before: prior?.kinds ?? null });
    for (let j = 0, m = squares ? squares.length : n; j < m; j++) { makeSquare(made.sheet, squares ? squares[j] : j, layers); yield 1; }
    // The squares that differ from the kinds made last: those of the cells changed since (all where they were made for
    // another table, or are of another size).
    const before = prior && same(prior.made) ? prior.made : null;
    const fresh = before ? t.squaresChanged(before.since - 1) : null;
    Object.assign(made, { table: t, version: t.version, since: prior ? prior.made.version : t.version, month, run, melt: t.melt, sea });
    const s = made.sheet, widest = (a: Float64Array, l: number) => a.subarray(l * n, (l + 1) * n).reduce((x, y) => Math.max(x, y), 0);
    const out: Kinds = {
      w, h, planes: P, cols, table: s.table, field: { w, h, layers, data: s.field },
      tallest: LATTICES.map((_, l) => widest(s.tall, l)), widest: LATTICES.map((_, l) => widest(s.wide, l)), walls, felled: s.felled.some(f => f !== 0), trees: s.trees, stood: s.stood, fresh,
    };
    this.sets[slot] = made;
    this.last = { made, kinds: out, slot };
    return out;
  }
}

/** The buffers of a set for a map of `n` squares, `w` across, whose kinds' table lays its planes as `texel` says. */
function sheetOf(a: Pick<Sheet, 't' | 'kindRow' | 'walls' | 'run' | 'autumn' | 'latitude' | 'sea' | 'before' | 'P' | 'n' | 'w' | 'texel'> & { cols: number; down: number; layers: number }): Sheet {
  const { cols, down, layers, ...rest } = a;
  return { ...rest, table: new Float32Array(4 * cols * down * a.n), field: new Float32Array(4 * layers * a.n), tall: new Float64Array(LATTICES.length * a.n), wide: new Float64Array(LATTICES.length * a.n), felled: new Uint8Array(a.n), trees: new Array(a.n), stood: new Float32Array(STOOD.n * a.P.kinds * a.n) };
}
