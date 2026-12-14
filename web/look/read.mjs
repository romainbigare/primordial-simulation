// What the tool reads back from the page: the kinds of cover of a square, from the cells' table (view/src/table.rs,
// view/src/stands.rs `row`).

/** The kinds of cover of the square that holds point `at` (x, y in squares) of the world the page stands on: for each,
 * its starting kind, height, m, the share of the ground its crowns cover and the share of walls in what it builds (of
 * its walls gene, log10 kg of walls per kg of matter), as a line of text; and the land's share of the square. */
export function kinds(page, [x, y]) {
  return page.evaluate(({ x, y }) => {
    const e = window.__ew, { K, TABLE_ROW } = e.layout, m = e.world.meta, t = m.tiles, c = e.live.cells, rows = c.rows, i = Math.floor(y) * m.w + Math.floor(x);
    const base = c.of[i] * c.len, land = rows[base + TABLE_ROW.land], kinds = c.kinds, out = [];
    for (let k = 0; k < kinds; k++) {
      const o = base + c.kindsAt + k * t.kind_row;
      if (rows[o + K.root] < 0 || rows[o + K.kg] <= 0) continue;
      const walls = 10 ** rows[o + K.walls] / (1 + 10 ** rows[o + K.walls]);
      out.push(`kind ${rows[o + K.root]} ${rows[o + K.height].toFixed(1)} m, crowns ${(100 * rows[o + K.cover]).toFixed(0)} %, walls ${(100 * walls).toFixed(0)} %`);
    }
    return `land ${(100 * land).toFixed(0)} %: ${out.join(', ') || 'no cover'}`;
  }, { x, y });
}

/** A mark's place among its kind's groups is kept in this many steps a group (lib/mark_kinds.wgsl `PLACE_STEPS`). */
const PLACE_STEPS = 16;

/** The marks the page holds in its trees' tiles, those of the version last decided, read back from the GPU (the first of the atlas' textures,
 * lib/cells.wgsl `mark_word`: one more than the mark's code, 0 for none): of each, its lattice and cell (fixed in the world), its square, its kind's
 * slot (a label the kind keeps while it lives) and its group, as `l x y square slot group` keys. Of each tile only the blocks decided count, and
 * only the cells of the tile itself (not the ring of the blocks about it, which another tile holds). */
export function marks(page) {
  return page.evaluate(async PLACE_STEPS => {
    const e = window.__ew, cm = e.vegetation.marks, k = cm.kinds, tt = e.vegetation.tiles, L = e.lattices, N = L.TILE_BLOCKS + 2, B = L.BLOCK_CELLS;
    if (!k || !tt.made) return [];
    const slots = [...Array(tt.held.length).keys()].filter(i => tt.held[i] && tt.store.slot(i)), last = Math.max(...slots.map(i => tt.store.slot(i).version));
    const t = tt.made.words[0], words = await e.map.st.gpu.read(t), P = k.planes;
    const texel = (plane, i) => 4 * ((((plane % L.PLANES_DOWN) * k.h + Math.floor(i / k.w)) * k.cols + Math.floor(plane / L.PLANES_DOWN)) * k.w + (i % k.w));
    const out = [];
    for (const i of slots.filter(i => tt.store.slot(i).version === last)) {
      const at = tt.store.slot(i).at, [ox, oy] = tt.origin(i), flags = tt.held[i].marks;
      for (let by = 1; by < N - 1; by++) for (let bx = 1; bx < N - 1; bx++) {
        if (!flags[by * N + bx]) continue;
        for (let y = 0; y < B; y++) for (let x = 0; x < B; x++) {
          const o = 4 * ((oy + by * B + y) * t.w + ox + bx * B + x), word = (words[o] | (words[o + 1] << 8) | (words[o + 2] << 16) | (words[o + 3] << 24)) >>> 0;
          if (!word) continue;
          const c = word - 1, step = c % (L.GROUPS * PLACE_STEPS), kd = Math.floor(c / (L.GROUPS * PLACE_STEPS));
          const kind = kd % P.kinds, sq = Math.floor(kd / P.kinds), slot = k.table[texel(P.label + (kind >> 2), sq) + (kind & 3)];
          out.push(`${at.depth} ${at.x * L.TILE_CELLS + (bx - 1) * B + x} ${at.y * L.TILE_CELLS + (by - 1) * B + y} ${sq} ${slot} ${Math.floor(step / PLACE_STEPS)}`);
        }
      }
    }
    return out;
  }, PLACE_STEPS);
}

/** From the marks of one year (`marks`) to those of the next, in % (README.md): of the first year's, those whose cell
 * holds a mark of the same square, slot and group (`stay`), another (`other`) or none (`go`); of the next year's, those
 * whose cell held none (`appear`); and the marks of each year. */
export function persist(a, b) {
  const cell = m => m.split(' ').slice(0, 3).join(' '), was = new Map(a.map(m => [cell(m), m])), now = new Map(b.map(m => [cell(m), m]));
  let stay = 0, other = 0, go = 0;
  for (const [c, m] of was) { const q = now.get(c); if (q === undefined) go++; else if (q === m) stay++; else other++; }
  const appear = b.filter(m => !was.has(cell(m))).length, pc = (v, of) => +(100 * v / Math.max(of, 1)).toFixed(1);
  return { stay: pc(stay, a.length), other: pc(other, a.length), go: pc(go, a.length), appear: pc(appear, b.length), marks: [a.length, b.length] };
}
