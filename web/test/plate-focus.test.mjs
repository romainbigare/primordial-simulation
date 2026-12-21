// The screen's sharpness, the focus field (web/src/plate-focus.ts). Run after `npx tsc -p .`: `node --test test/plate-focus.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P, screenOf, worldOf } from './plate-kit.mjs';

const g = worldOf(32), S = 400, sc = screenOf(10, 10, S), lv = P.levelsAt(g, S * 2), n = lv.fine, FRAME = 1000 / 60;
const [d0] = g.meta.depths;
const SUB = P.FIELD_SUB;
/** Plates held: every plate down to depth `d`, and below it those `keep` names. */
const held = (d, keep = () => false) => p => (p.depth <= d || keep(p) ? P.keyOf(p.depth, p.x, p.y) + 1 : null);
const sharp = held(n), soft = held(n - 3), half = held(n - 3, p => p.depth > n - 3 && p.depth <= n && p.x * 2 ** (n - p.depth) < 42);
/** The field stepped `frames` frames from `from` (a frame each), the plates as `slotOf` names; the fields it passed through. */
function run(focus, slotOf, frames, from = 0, screen = sc) {
  const out = [];
  for (let f = 1; f <= frames; f++) {
    focus.step(g, screen, P.choose(g, screen, slotOf), slotOf, from + f * FRAME);
    out.push(focus.field);
  }
  return out;
}
const rest = (focus, slotOf, from = 0, screen = sc) => run(focus, slotOf, 400, from, screen).pop();
const cellsAt = f => new Map(f.cells.map(c => [`${c.at.x},${c.at.y}`, c]));

/** Resolve a depth directly from the store, including the source fallback. */
function directHeld(at, depth, cap, slotOf) {
  if (!cap.at) return cap;
  for (let d = Math.min(Math.max(depth, d0), cap.at.depth); d >= d0; d--) {
    const p = P.ancestorAt(at, d), slot = slotOf(p);
    if (slot !== null) return { slot, soft: at.depth - d, at: p };
  }
  return cap;
}

test('ancestor paths match direct searches across gaps, duplicate slots and source fallback', () => {
  const at = { depth: d0 + 7, x: 93, y: 57 };
  for (let mask = 0; mask < 256; mask++) for (const duplicate of [false, true]) {
    const slotOf = p => mask & (1 << (p.depth - d0)) ? (duplicate ? p.depth % 3 : p.depth) : null;
    const cap = P.sourceOf(g, at, slotOf);
    for (let high = d0 - 1; high <= at.depth + 1; high++) {
      const expected = [];
      for (let depth = high; depth >= d0; depth--) {
        const source = directHeld(at, depth, cap, slotOf);
        if (source.at && !expected.some(s => s.slot === source.slot)) expected.push(source);
      }
      assert.deepEqual(P.readsOf(g, { at, high }, slotOf), expected, `reads mask ${mask}, high ${high}`);
      const chain = Array.from({ length: P.PLATE_CHAIN }, (_, i) => {
        const source = directHeld(at, high - i, cap, slotOf);
        return source.at ? { slot: source.slot, k: at.depth - source.at.depth, at: source.at } : { slot: -1, k: 0, at: null };
      });
      assert.deepEqual(P.chainOf(g, { at, top: high }, slotOf), chain, `chain mask ${mask}, top ${high}`);
    }
  }
});

test('each ancestor is looked up only once per reads or chain traversal', () => {
  const at = { depth: d0 + 9, x: 93, y: 57 }, expected = at.depth - d0 + 1;
  for (const mask of [0, 0b1111110000, 0b1101111111, 0b1111111111]) {
    const calls = new Map(), slotOf = p => {
      calls.set(p.depth, (calls.get(p.depth) ?? 0) + 1);
      return mask & (1 << (p.depth - d0)) ? p.depth : null;
    };
    P.readsOf(g, { at, high: at.depth }, slotOf);
    assert.equal([...calls.values()].reduce((a, b) => a + b, 0), expected);
    assert.ok([...calls.values()].every(count => count === 1));
    calls.clear();
    P.chainOf(g, { at, top: at.depth }, slotOf);
    assert.equal([...calls.values()].reduce((a, b) => a + b, 0), expected);
    assert.ok([...calls.values()].every(count => count === 1));
  }
  let previous = 0;
  const allHeld = p => { previous++; return p.depth; }, cap = P.sourceOf(g, at, allHeld);
  for (let depth = at.depth; depth >= d0; depth--) directHeld(at, depth, cap, allHeld);
  assert.equal(previous, 2 * expected, 'direct reads search each held ancestor twice');
});

test('independent focus fields never share a GPU upload stamp', () => {
  const first = run(new P.Focus(), sharp, 1)[0], second = run(new P.Focus(), half, 1)[0];
  assert.notEqual(first.lattice.stamp, second.lattice.stamp);
});

test('the level is continuous over every border of the cells and at every corner', () => {
  const focus = new P.Focus(), f = rest(focus, half), at = cellsAt(f);
  let pairs = 0;
  for (const c of f.cells) for (const [dx, dy] of [[1, 0], [0, 1]]) {
    const o = at.get(`${c.at.x + dx},${c.at.y + dy}`);
    if (!o) continue;
    pairs++;
    for (let k = 0; k <= 20; k++) {
      const t = k / 20, here = dx ? P.levelAt(f, c, 1, t) : P.levelAt(f, c, t, 1), there = dx ? P.levelAt(f, o, 0, t) : P.levelAt(f, o, t, 0);
      assert.ok(Math.abs(here - there) < 1e-9, `${here} against ${there}`);
    }
  }
  assert.ok(pairs > 4);
  for (const c of f.cells) for (const [tx, ty] of [[0, 0], [1, 0], [0, 1], [1, 1]]) assert.ok(Number.isFinite(P.levelAt(f, c, tx, ty)));
});

test('the level never rises faster than two levels in FOCUS_MS, whatever the frame (a stalled frame counts STEP_CAP_MS)', () => {
  const focus = new P.Focus();
  let last = run(focus, soft, 1)[0], t = FRAME;
  for (const [slotOf, dt] of [[soft, FRAME], [sharp, FRAME], [sharp, FRAME], [half, 7], [sharp, 2000], [sharp, FRAME], [sharp, 40]]) {
    t += dt;
    focus.step(g, sc, P.choose(g, sc, slotOf), slotOf, t);
    const f = focus.field, most = Math.min(0.5, Math.min(dt, P.STEP_CAP_MS) * 2 / P.FOCUS_MS);
    for (let i = 0; i < f.lattice.levels.length; i++) assert.ok(f.lattice.levels[i] - last.lattice.levels[i] <= most + 1e-6, `rose ${f.lattice.levels[i] - last.lattice.levels[i]} in ${dt} ms`);
    last = f;
  }
});

test('a single ready level rises linearly and finishes within one frame of FOCUS_MS', () => {
  const focus = new P.Focus(), start = run(focus, held(n - 1), 1)[0];
  const count = Math.ceil(P.FOCUS_MS / FRAME);
  const frames = run(focus, sharp, count, FRAME);
  for (const [i, frame] of frames.entries()) {
    const expected = Math.min(1, (i + 1) * FRAME / P.FOCUS_MS);
    assert.ok(frame.lattice.levels.every((v, k) => Math.abs(v - start.lattice.levels[k] - expected) < 1e-6));
  }
  assert.equal(focus.moving(), false);
});

test('a plate that lands appears gradually, and the field comes to rest at the plates', () => {
  const focus = new P.Focus();
  rest(focus, soft);
  const start = focus.field.lattice.levels.slice(), frames = run(focus, sharp, Math.ceil(3 * P.FOCUS_MS / FRAME) + 40, 400 * FRAME);
  const mid = frames[0].lattice.levels;
  assert.ok(mid.every((v, i) => v - start[i] <= 1 + 1e-6) && mid.some((v, i) => v > start[i]), 'a plate shows in steps, not at once');
  assert.equal(focus.moving(), false);
  assert.ok(frames.at(-1).lattice.levels.every(v => v <= n + 1e-9));
  assert.ok(Math.max(...frames.at(-1).lattice.levels) > n - 1e-6, 'the plates held are all of the depth shown');
});

test('a level falls at once only where its plate is lost, and only to the plates that are left', () => {
  const focus = new P.Focus(), t0 = 400 * FRAME;
  rest(focus, sharp);
  // nothing lost, nothing changed: no level falls
  const before = focus.field.lattice.levels.slice();
  run(focus, sharp, 30, t0);
  assert.ok(focus.field.lattice.levels.every((v, i) => v >= before[i] - 1e-9));
  // the plates of the depth shown go: the next frame holds the level at the depth above, at once
  focus.step(g, sc, P.choose(g, sc, held(n - 1)), held(n - 1), t0 + 31 * FRAME);
  assert.ok(focus.field.lattice.levels.every(v => v <= n - 1 + 1e-9), 'at once');
  assert.ok(focus.field.lattice.levels.some(v => v > n - 1 - 1e-9));
});

test('at rest neighbours differ by at most one level, and a sharp cell beside a soft one is cut to soft + 1', () => {
  const focus = new P.Focus(), f = rest(focus, half), { cols, rows, levels } = f.lattice;
  const at = (a, b) => levels[b * cols + a];
  for (let b = 0; b < rows; b++) for (let a = 0; a < cols; a++) for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    if (a + dx < cols && b + dy >= 0 && b + dy < rows) assert.ok(Math.abs(at(a, b) - at(a + dx, b + dy)) <= 1 + 1e-6);
  }
  // (the view's cells lie in one plate of depth n - 2: the soft part is the cells whose own plates are not held, two levels soft.)
  assert.ok(Math.max(...levels) > n - 1e-6 && Math.min(...levels) < n - 1, 'both a sharp part and a soft one');
  const width = f.cells.map(c => { let w = 0; for (let k = 0; k <= SUB; k++) if (P.levelAt(f, c, k / SUB, 0.5) < n - 1e-6) w++; return w; });
  assert.ok(Math.max(...width) <= SUB + 1);
});

test('every plate a pixel reads is in the cell reads, and a level on a whole depth reads one plate', () => {
  const focus = new P.Focus(), f = rest(focus, half);
  for (const c of f.cells) {
    const chain = P.chainOf(g, c, half), reads = new Set(P.readsOf(g, c, half).map(s => s.slot));
    for (let i = 0; i <= 20; i++) for (let j = 0; j <= 20; j++) {
      const level = P.levelAt(f, c, i / 20, j / 20), u = c.top - level;
      assert.ok(u >= -1e-6 && u <= P.PLATE_CHAIN - 1 + 1e-6, `the chain holds the level: ${u}`);
      for (const k of [Math.floor(u), Math.min(Math.ceil(u), P.PLATE_CHAIN - 1)]) {
        const link = chain[k];
        assert.ok(link.at !== null && link.at.depth <= c.top - k);
        assert.ok(reads.has(link.slot), 'in the reads');
      }
    }
  }
});

test('a zoom out and in again, with no plate landing, leaves the levels where they were', () => {
  const focus = new P.Focus(), far = screenOf(10, 10, S / 2), there = rest(focus, half), before = there.lattice.levels.slice();
  assert.notEqual(P.levelsAt(g, S).fine, n);
  run(focus, half, 5, 400 * FRAME, far);
  run(focus, half, 5, 405 * FRAME);
  const after = rest(focus, half, 410 * FRAME);
  assert.equal(after.cells.length, there.cells.length);
  assert.ok(after.lattice.levels.every((v, i) => Math.abs(v - before[i]) < 1e-6));
});

test('a globe is one field across its seam, and a map with no plates holds none', () => {
  const w = g.map.w, s = 12, wide = { cam: { s, ox: -10 * s, oy: 0 }, w: 390, h: 300, dpr: 2, copies: [-10 * s, -10 * s + w * s], wrap: true };
  const focus = new P.Focus(), f = rest(focus, held(P.levelsAt(g, s * 2).fine), 0, wide);
  assert.ok(f.cells.some(c => c.copy === 1) && Number.isFinite(Math.min(...f.lattice.levels)));
  focus.step(g, wide, P.choose(g, wide, () => null), () => null, 1e6);
  assert.equal(focus.field, null);
});

/** What a pixel at (`tx`, `ty`) of the cell `c` shows: the share of each plate (by `key`) the level asks (the shader's two reads of the chain). */
function shows(f, c, tx, ty, key) {
  const below = Math.min(Math.max(c.top - P.levelAt(f, c, tx, ty), 0), P.PLATE_CHAIN - 1), near = Math.min(Math.floor(below), P.PLATE_CHAIN - 2), share = below - near, out = new Map();
  for (const [link, w] of [[c.chain[near], 1 - share], [c.chain[near + 1], share]]) out.set(key(link), (out.get(key(link)) ?? 0) + w);
  return out;
}
const apart = (a, b) => { let d = 0; for (const k of new Set([...a.keys(), ...b.keys()])) d += Math.abs((a.get(k) ?? 0) - (b.get(k) ?? 0)); return d / 2; };

test('while plates land in any order, a pixel changes by at most the rate, and two cells meet on the same depth of plate at every border', () => {
  const cellsOf = P.cellsInView(g, sc, n), resident = new Set(), later = [];
  for (let d = d0; d <= n - 6; d++) for (const p of P.cellsInView(g, sc, d)) resident.add(P.keyOf(p.depth, p.x, p.y));
  for (let d = n - 5; d <= n; d++) for (const p of P.cellsInView(g, sc, d)) later.push(p);
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  later.sort(() => rnd() - 0.5);
  const slotOf = p => (resident.has(P.keyOf(p.depth, p.x, p.y)) ? P.keyOf(p.depth, p.x, p.y) + 1 : null), focus = new P.Focus(), rate = FRAME * 2 / P.FOCUS_MS;
  const byPlate = l => (l.at ? P.keyOf(l.at.depth, l.at.x, l.at.y) : -1), byDepth = l => (l.at ? l.at.depth : -1);
  let before = null, t = 0;
  assert.ok(cellsOf.length > 4);
  for (let frame = 0; frame < 700; frame++) {
    t += FRAME;
    for (let k = 0; k < 3 && later.length; k++) { const p = later.shift(); resident.add(P.keyOf(p.depth, p.x, p.y)); }
    focus.step(g, sc, P.choose(g, sc, slotOf), slotOf, t);
    const f = focus.field, cells = P.drawCells(g, f, slotOf), at = new Map(cells.map(c => [`${c.at.x},${c.at.y}`, c])), now = new Map();
    for (const c of cells) for (let i = 0; i <= 2; i++) for (let j = 0; j <= 2; j++) now.set(`${c.at.x},${c.at.y},${i},${j}`, shows(f, c, i / 2, j / 2, byPlate));
    if (before) for (const [k, v] of now) if (before.has(k)) assert.ok(apart(v, before.get(k)) <= rate + 1e-6, `a pixel changed by ${apart(v, before.get(k))} in a frame`);
    before = now;
    for (const c of cells) for (const [dx, dy] of [[1, 0], [0, 1]]) {
      const o = at.get(`${c.at.x + dx},${c.at.y + dy}`);
      if (!o) continue;
      for (let k = 0; k <= 4; k++) {
        const a = dx ? shows(f, c, 1, k / 4, byDepth) : shows(f, c, k / 4, 1, byDepth), b = dx ? shows(f, o, 0, k / 4, byDepth) : shows(f, o, k / 4, 0, byDepth);
        assert.ok(apart(a, b) < 1e-6, `cells meet on plates of different depths at frame ${frame}`);
      }
    }
  }
});

test('a cell whose corners differ by the most the field allows shows each pixel as the plates at the floor and the ceiling of its level, whatever the fraction', () => {
  const cell = rest(new P.Focus(), sharp).cells[0], focus = new P.Focus(), cols = SUB + 2;
  const byDepth = l => (l.at ? l.at.depth : -1);
  for (let step = 1; step < 20; step++) {
    const offset = step / 20, levels = new Float32Array(cols * cols);
    for (let y = 0; y < cols; y++) for (let x = 0; x < cols; x++) levels[y * cols + x] = n - SUB - 1 + offset + Math.max(x, y);
    const lattice = { cols, rows: cols, n, levels, stamp: 0 }, c = focus.cellOf(cell, lattice, 0, 0, n + 1, d0, n), f = { n, lattice, cells: [c] }, chain = P.chainOf(g, c, sharp);
    c.chain = chain;
    for (let i = 0; i <= 8; i++) {
      const level = P.levelAt(f, c, i / 8, i / 8), low = Math.floor(level), ideal = new Map([[low, 1 - (level - low)]]);
      if (level > low) ideal.set(low + 1, level - low);
      assert.ok(apart(shows(f, c, i / 8, i / 8, byDepth), ideal) < 1e-6, `at level ${level} the pixel shows the wrong depths`);
    }
  }
});

test('a plate the field reads is every plate whose loss would move a level: nothing else is needed to keep the screen as it is', () => {
  const f = rest(new P.Focus(), half), reads = new Set(P.fieldReads(g, f, half).map(s => s.slot));
  const [nx] = P.across(g.meta, g.map, n), xs = f.cells.map(c => c.at.x), ys = f.cells.map(c => c.at.y);
  const levels = field => (field ? Array.from(field.lattice.levels).map(v => +v.toFixed(6)).join() : 'none');
  const before = levels(f), tried = new Set();
  for (let y = Math.min(...ys) - 2; y <= Math.max(...ys) + 2; y++) for (let x = Math.min(...xs) - 2; x <= Math.max(...xs) + 2; x++) {
    if (x < 0 || y < 0 || x >= nx) continue;
    for (let d = d0; d <= n; d++) {
      const p = P.ancestorAt({ depth: n, x, y }, d), key = P.keyOf(p.depth, p.x, p.y);
      if (tried.has(key) || half(p) === null) continue;
      tried.add(key);
      const without = q => (P.keyOf(q.depth, q.x, q.y) === key ? null : half(q));
      const g2 = rest(new P.Focus(), without);
      if (levels(g2) !== before) assert.ok(reads.has(half(p)), `the loss of plate ${p.depth}/${p.x}/${p.y} moves a level, but the field does not read it`);
    }
  }
  assert.ok(tried.size > 20);
});

test('the field reads only what is drawn: places off the screen that hold nothing but their roots pull no level of the screen down, so a screen sharp at its centre is as sharp at its rim', () => {
  for (const mpp of [0.03, 0.3, 3]) {
    const s = 2000 / mpp, view = screenOf(21.77, 12.9, s, 390, 844, 2), depth = P.levelsAt(g, s * 2).fine, key = a => P.keyOf(a.depth, a.x, a.y), kept = new Set(P.rootPlates(g).map(key));
    for (const at of P.cellsInView(g, view, depth)) for (const w of P.windowOf(g, at, depth)) kept.add(key(w));
    const slotOf = p => (kept.has(key(p)) ? key(p) + 1 : null), f = rest(new P.Focus(), slotOf, 0, view);
    assert.ok(f.cells.every(c => c.top === depth), `${mpp} m/px: every cell reads the depth shown`);
    assert.ok(Array.from(f.lattice.levels).every(v => v === depth), `${mpp} m/px: every corner is at the depth shown`);
  }
});

test('contributing slots cover both blend endpoints without unused fallbacks or duplicate ancestors', () => {
  const focus = new P.Focus();
  for (const f of [...run(focus, half, 4), ...run(focus, sharp, 6, 4 * FRAME)]) {
    for (const c of P.drawCells(g, f, sharp)) {
      const slots = P.contributingSlots(c);
      let low = Infinity, high = -Infinity;
      for (let y = 0; y <= SUB; y++) for (let x = 0; x <= SUB; x++) {
        const level = P.levelAt(f, c, x / SUB, y / SUB);
        low = Math.min(low, level); high = Math.max(high, level);
      }
      const expected = c.chain.filter((_, i) => c.top - i >= Math.floor(low) && c.top - i <= Math.ceil(high));
      assert.deepEqual(slots, [...new Set(expected.map(link => link.slot))]);
      assert.deepEqual(P.contributingSlots({ ...c, chain: c.chain.map(() => ({ slot: 3 })) }), [3]);
    }
  }
});
