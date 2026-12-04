// The kinds' table of the frame before, set out as the latest frame's, so the marks blend between the two frames
// (between.ts, lib/mark.wgsl `kind`). A kind has no fixed place in its square's table (they are in the order of their
// weight), but a label that keeps: its slot in the square's cover (`K.slot`). So the frame before is laid kind by kind
// against the latest: a kind of the latest takes its own kind of the frame before (by slot), or, where it was not
// there, its own numbers with no chance of marks (it comes in as that chance grows); a kind the latest no longer holds
// is kept in a spare place of its square with no chance of marks (it goes out as that chance falls), with its numbers
// of the frame before. A kind that has no spare place to go out in leaves at once.
import { Kinds, PLANES_DOWN, Planes } from './canopy';
import { LATTICES } from './lattices';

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
    wide(P.form), wide(P.from), wide(P.to), wide(P.height),
    ...LATTICES.map((_, l) => wide(P.width + l * P.kinds)),
  ];
}

/** The place of the first number of plane `plane` of square `i` in the kinds' table of `k`. */
const kindTexel = (k: Kinds, plane: number, i: number) => 4 * ((((plane % PLANES_DOWN) * k.h + Math.floor(i / k.w)) * k.cols + Math.floor(plane / PLANES_DOWN)) * k.w + (i % k.w));

/** Whether kind `t` of square `i` of `k` holds plants: some group has a height (kinds with none are not set out). */
function kindHeld(k: Kinds, i: number, t: number): boolean {
  const at = kindTexel(k, k.planes.height + t, i);
  return k.table[at] + k.table[at + 1] + k.table[at + 2] + k.table[at + 3] > 0;
}

/** The slot of kind `t` of square `i` of `k` in its cell's cover. */
const kindSlot = (k: Kinds, i: number, t: number) => k.table[kindTexel(k, k.planes.label + (t >> 2), i) + (t & 3)];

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
 * kind, see above): `before` as the latest frame's table is laid out, and `latest`, the latest's with the kinds that
 * left kept in its spare places. Where there is no frame before, or it is of a map of another size, both are the latest's. */
export function laidBefore(before: Kinds | null, now: Kinds): { before: Float32Array; latest: Float32Array } {
  if (!before || before.w !== now.w || before.h !== now.h) return { before: now.table, latest: now.table };
  const n = now.w * now.h, out = new Float32Array(now.table.length), latest = now.table.slice();
  for (let i = 0; i < n; i++) {
    const free: number[] = [], matched = new Set<number>();
    for (let t = 0; t < now.planes.kinds; t++) {
      if (!kindHeld(now, i, t)) { free.push(t); continue; }
      const slot = kindSlot(now, i, t);
      let u = -1;
      for (let q = 0; q < before.planes.kinds && u < 0; q++) if (kindHeld(before, i, q) && kindSlot(before, i, q) === slot) u = q;
      if (u >= 0) matched.add(u);
      // (A kind that was not there: its own numbers, with no chance of marks.)
      if (u >= 0) copyKindTo(before, u, now, out, t, i, false); else copyKindTo(now, t, now, out, t, i, true);
    }
    for (let q = 0; q < before.planes.kinds && free.length; q++) {
      if (!kindHeld(before, i, q) || matched.has(q)) continue;
      const t = free.shift()!;
      copyKindTo(before, q, now, out, t, i, false);
      copyKindTo(before, q, now, latest, t, i, true);
    }
  }
  return { before: out, latest };
}

/** The two tables side by side in the rows the GPU's texture takes: each row of the latest's (`row` numbers) with the
 * frame before's after it (lib/mark.wgsl `kind`). */
export function sideBySide(latest: Float32Array, before: Float32Array, row: number): Float32Array {
  const out = new Float32Array(2 * latest.length);
  for (let r = 0; r * row < latest.length; r++) {
    out.set(latest.subarray(r * row, (r + 1) * row), 2 * r * row);
    out.set(before.subarray(r * row, (r + 1) * row), (2 * r + 1) * row);
  }
  return out;
}
