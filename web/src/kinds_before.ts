// The kinds' table of the frame before, set out as the latest frame's, so the marks blend between the two frames
// (between.ts, lib/mark_kinds.wgsl `kind`). A kind has no fixed place in its square's table (they are in the order of their
// weight), but a label that keeps: its slot in the square's cover (`K.slot`). So the frame before is laid kind by kind
// against the latest: a kind of the latest takes its own kind of the frame before (by slot), or, where it was not
// there, its own numbers with no chance of marks (it comes in as that chance grows); a kind the latest no longer holds
// is kept in a spare place of its square with no chance of marks (it goes out as that chance falls), with its numbers
// of the frame before. A kind that has no spare place to go out in leaves at once.
import { Kinds, Planes } from './canopy';
import { PLANES_DOWN } from './layout';
import { LATTICES } from './lattices';
import type { Steps } from './month-stage';

/** One number of a kind in the table: its plane, and its component (the quad planes hold a kind's number in the
 * component its place among four says; the others hold its four numbers, `null`), and whether it is a lattice's chance of marks. */
interface KindEntry { plane: number; comp: number | null; chance: boolean }

/** The numbers a kind `t` of a table of planes `P` is made of: as many in any table, in the same order. */
function kindEntries(P: Planes, t: number): KindEntry[] {
  const quad = [P.strips, P.rest, P.roots, P.label, P.reach, P.patch].map(plane => ({ plane: plane + (t >> 2), comp: t & 3, chance: false }));
  const wide = (plane: number, chance = false): KindEntry => ({ plane: plane + t, comp: null, chance });
  return [
    ...quad,
    ...LATTICES.map((_, l) => wide(P.chance + l * P.kinds, true)),
    wide(P.form), wide(P.from), wide(P.to), wide(P.height), wide(P.closed),
    ...LATTICES.map((_, l) => wide(P.width + l * P.kinds)),
  ];
}

/** The place of the first number of plane `plane` of square `i` in the kinds' table of `k`. */
export const kindTexel = (k: Kinds, plane: number, i: number) => 4 * ((((plane % PLANES_DOWN) * k.h + Math.floor(i / k.w)) * k.cols + Math.floor(plane / PLANES_DOWN)) * k.w + (i % k.w));

/** Whether kind `t` of square `i` of `k` holds plants: some group has a height (kinds with none are not set out). */
export function kindHeld(k: Kinds, i: number, t: number): boolean {
  const at = kindTexel(k, k.planes.height + t, i);
  return k.table[at] + k.table[at + 1] + k.table[at + 2] + k.table[at + 3] > 0;
}

/** The slot of kind `t` of square `i` of `k` in its cell's cover. */
export const kindSlot = (k: Kinds, i: number, t: number) => k.table[kindTexel(k, k.planes.label + (t >> 2), i) + (t & 3)];

/** Copy kind `from` of square `i` of `src` into kind `to` of square `i` of the table `into` of `dst`, a lattice's chance of marks as 0 where `calm`. */
function copyKindTo(src: Kinds, from: number, dst: Kinds, into: Float32Array, to: number, i: number, calm: boolean): void {
  const a = kindEntries(src.planes, from), b = kindEntries(dst.planes, to);
  a.forEach((e, n) => {
    const o = kindTexel(src, e.plane, i), p = kindTexel(dst, b[n].plane, i);
    for (let c = 0; c < (e.comp === null ? 4 : 1); c++) {
      const v = src.table[o + (e.comp ?? c)];
      into[p + (b[n].comp ?? c)] = calm && e.chance ? 0 : v;
    }
  });
}

/** The kinds' tables of the frame before and the latest frame `now` as the GPU takes them (the same layout, kind for
 * kind, see above), and both side by side in the rows of the GPU's texture (lib/mark_kinds.wgsl `kind`): each row of the
 * latest's with the frame before's after it. `before` is the frame before's laid as the latest frame's; `latest`, the
 * latest's with the kinds that left kept in its spare places. Where there is no frame before, or it is of a map of
 * another size, both are the latest's. The arrays are kept and laid over again (`lay`), square by square. */
export class Laid {
  before = new Float32Array(0);
  latest = new Float32Array(0);
  /** Both side by side (`row` numbers a texture row each). */
  sheet = new Float32Array(0);

  /** Hold what `o` holds, so that it is laid over again from there. */
  copyFrom(o: Laid): void {
    if (this.latest.length !== o.latest.length) [this.before, this.latest, this.sheet] = [new Float32Array(o.latest.length), new Float32Array(o.latest.length), new Float32Array(o.sheet.length)];
    this.before.set(o.before); this.latest.set(o.latest); this.sheet.set(o.sheet);
  }

  /** Lay `now` against `before` in the squares `squares` (null: all), the others being laid as they were, and set the rows
   * of `sheet` of the map rows they lie in (a step is a square laid). Returns the first and last map row set, or null where all are. */
  *lay(before: Kinds | null, now: Kinds, squares: Uint32Array | null): Steps<[number, number] | null> {
    const len = now.table.length, row = 4 * now.cols * now.w;
    if (this.latest.length !== len) {
      [this.before, this.latest, this.sheet] = [new Float32Array(len), new Float32Array(len), new Float32Array(2 * len)];
      squares = null;
    }
    if (squares && squares.length === 0) return [0, -1];
    const alone = !before || before.w !== now.w || before.h !== now.h, n = now.w * now.h;
    if (squares === null && alone) { this.latest.set(now.table); this.before.set(now.table); }
    else {
      if (squares === null) this.before.fill(0);
      for (let j = 0, m = squares ? squares.length : n; j < m; j++) { this.square(alone ? null : before, now, squares ? squares[j] : j); yield 1; }
    }
    // The map rows set, and each of the texture's rows in them (a plane's row of a map row: `down` of them).
    const rows = len / row, down = rows / now.h;
    const [y0, y1] = squares === null ? [0, now.h - 1] : [Math.floor(squares[0] / now.w), Math.floor(squares[squares.length - 1] / now.w)];
    for (let y = y0; y <= y1; y++) for (let p = 0; p < down; p++) {
      const r = p * now.h + y;
      this.sheet.set(this.latest.subarray(r * row, (r + 1) * row), 2 * r * row);
      this.sheet.set(this.before.subarray(r * row, (r + 1) * row), (2 * r + 1) * row);
    }
    return squares === null ? null : [y0, y1];
  }

  /** Square `i`: its kinds of `now` taken over by the kinds of `before` that stand in their slots, the others coming in
   * with no chance of marks, and kinds of `before` it no longer holds going out in its spare places. */
  private square(before: Kinds | null, now: Kinds, i: number): void {
    const own = (into: Float32Array, zero: boolean) => {
      for (let p = 0; p < now.planes.count; p++) { const o = kindTexel(now, p, i); if (zero) into.fill(0, o, o + 4); else into.set(now.table.subarray(o, o + 4), o); }
    };
    own(this.latest, false);
    if (!before) { own(this.before, false); return; }
    own(this.before, true);
    const free: number[] = [], matched = new Set<number>();
    for (let t = 0; t < now.planes.kinds; t++) {
      if (!kindHeld(now, i, t)) { free.push(t); continue; }
      const slot = kindSlot(now, i, t);
      let u = -1;
      for (let q = 0; q < before.planes.kinds && u < 0; q++) if (kindHeld(before, i, q) && kindSlot(before, i, q) === slot) u = q;
      if (u >= 0) matched.add(u);
      // (A kind that was not there: its own numbers, with no chance of marks.)
      if (u >= 0) copyKindTo(before, u, now, this.before, t, i, false); else copyKindTo(now, t, now, this.before, t, i, true);
    }
    for (let q = 0; q < before.planes.kinds && free.length; q++) {
      if (!kindHeld(before, i, q) || matched.has(q)) continue;
      const t = free.shift()!;
      copyKindTo(before, q, now, this.before, t, i, false);
      copyKindTo(before, q, now, this.latest, t, i, true);
    }
  }
}
