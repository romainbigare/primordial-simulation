// The cover of each frame of the live world (canopy.ts `Kinds`), made from the cells' table (cell-table.ts) in buffers that
// are kept and laid over again, so a frame costs no new arrays: two sets, the frame shown and the frame before (the marks
// blend between them, textures.ts). A frame of a new date is made in the set of the frame before, which is then no longer
// needed; a frame of the same date (an edit, a pause, a settle) takes the place of the shown one in its own set, and the
// frame before stays. A square is made again only where its cell changed since its set was last made; the rest of its
// numbers are those the set holds.
import { between } from './between';
import type { CellTable } from './cell-table';
import type { Rgb } from './style';
import { Kinds, Sheet, layoutOf, makeSquare, patchLayer, patched } from './canopy';
import { PATCHES } from './layout';
import { LATTICES } from './lattices';

/** The sets of buffers: the cover shown and the cover before it. */
const SETS = 2;

/** A set of buffers, and what it was made for: the table and its version, the cooling and the melting point. */
interface Made { sheet: Sheet; layers: number; table: CellTable; version: number; falling: number; melt: number }

export class CoverMaker {
  private sets: (Made | null)[] = new Array(SETS).fill(null);
  /** The set the last kinds were made in, and those kinds. */
  private last: { made: Made; kinds: Kinds; slot: number } | null = null;
  /** The frame (`between.frames`) the last kinds were made for: a frame past it is of a new date. */
  private seen = -1;

  /** The kinds of the table `t` of a map `w` x `h` squares, the cover's walls `walls`, the ground cooling by `falling`
   * (style.ts `cooling`): those made before where `t` and the cooling are as they were. */
  make(w: number, h: number, t: CellTable, kindRow: number, walls: Rgb, falling: number): Kinds {
    const same = (m: Made) => m.table === t && m.falling === falling && m.melt === t.melt;
    if (this.last && same(this.last.made) && this.last.made.version === t.version && this.last.kinds.w === w && this.last.kinds.h === h) return this.last.kinds;
    const n = w * h, kinds = t.kinds, { P, cols, down, texel } = layoutOf(w, h, kinds);
    const layers = patchLayer(patched(t, n) ? PATCHES : 1);
    const turned = this.seen !== between.frames;
    this.seen = between.frames;
    const slot = this.last && !turned ? this.last.slot : ((this.last?.slot ?? -1) + 1) % SETS, held = this.sets[slot];
    const fits = held !== null && held.sheet.w === w && held.sheet.n === n && held.sheet.P.kinds === kinds && held.layers === layers;
    const made: Made = fits ? held : { sheet: sheetOf({ t, kindRow, walls, falling, P, n, w, cols, down, texel, layers }), layers, table: t, version: -1, falling, melt: t.melt };
    // The squares to make again: those of the cells changed since this set was made, all where it is new or was made for
    // another table or cooling.
    const squares = fits && same(made) ? t.squaresChanged(made.version) : null;
    Object.assign(made.sheet, { t, kindRow, walls, falling });
    for (let j = 0, m = squares ? squares.length : n; j < m; j++) makeSquare(made.sheet, squares ? squares[j] : j, layers);
    // The squares that differ from the kinds made last: those of the cells changed since (all where they were made for
    // another table or cooling, or are of another size).
    const before = this.last && same(this.last.made) && this.last.kinds.w === w && this.last.kinds.h === h && this.last.kinds.planes.kinds === kinds ? this.last.made : null;
    const fresh = before ? t.squaresChanged(before.version) : null;
    Object.assign(made, { table: t, version: t.version, falling, melt: t.melt });
    const s = made.sheet, widest = (a: Float64Array, l: number) => a.subarray(l * n, (l + 1) * n).reduce((x, y) => Math.max(x, y), 0);
    const out: Kinds = {
      w, h, planes: P, cols, table: s.table, field: { w, h, layers, data: s.field },
      tallest: LATTICES.map((_, l) => widest(s.tall, l)), widest: LATTICES.map((_, l) => widest(s.wide, l)), walls, felled: s.felled.some(f => f !== 0), trees: s.trees, fresh,
    };
    this.sets[slot] = made;
    this.last = { made, kinds: out, slot };
    return out;
  }
}

/** The buffers of a set for a map of `n` squares, `w` across, whose kinds' table lays its planes as `texel` says. */
function sheetOf(a: Pick<Sheet, 't' | 'kindRow' | 'walls' | 'falling' | 'P' | 'n' | 'w' | 'texel'> & { cols: number; down: number; layers: number }): Sheet {
  const { cols, down, layers, ...rest } = a;
  return { ...rest, table: new Float32Array(4 * cols * down * a.n), field: new Float32Array(4 * layers * a.n), tall: new Float64Array(LATTICES.length * a.n), wide: new Float64Array(LATTICES.length * a.n), felled: new Uint8Array(a.n), trees: new Array(a.n) };
}
