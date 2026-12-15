// What the screen shows of the plates (web/src/plate-choice.ts). Run after `npx tsc -p .`: `node --test test/plate-choice.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P, screenOf, worldOf } from './plate-kit.mjs';

const g = worldOf(32), [d0] = g.meta.depths, S = 400;
const sc = screenOf(10, 10, S);
const all = () => 7;
const only = keep => p => (keep(p) ? 7 : null);

test('each plate under the screen is a cell once, and the cells tile it', () => {
  const lv = P.levelsAt(g, S * 2), cells = P.choose(g, sc, all);
  assert.equal(cells.length, P.cellsInView(g, sc, lv.fine).length);
  const c = P.cover(g, sc, cells);
  assert.equal(c.uncoveredPx, 0);
  assert.ok(Math.abs(c.softPx.reduce((a, b) => a + b) - 390 * 844) < 1e-6);
  assert.deepEqual(c.softPx.slice(1), [0, 0, 0]);
});

test('a missing plate is held by its nearest resident ancestor', () => {
  const lv = P.levelsAt(g, S * 2), cells = P.choose(g, sc, only(p => p.depth <= lv.fine - 2));
  for (const cell of cells) {
    assert.equal(cell.resident.soft, 2);
    assert.deepEqual(cell.resident.at, P.ancestorAt(cell.at, lv.fine - 2));
  }
  const c = P.cover(g, sc, cells);
  assert.equal(c.uncoveredPx, 0);
  assert.ok(c.softPx[2] > 0 && c.softPx[0] === 0);
});

test('with only the coarsest plate resident nothing is uncovered; with nothing resident all is', () => {
  const root = only(p => p.depth === d0);
  assert.equal(P.cover(g, sc, P.choose(g, sc, root)).uncoveredPx, 0);
  const none = P.cover(g, sc, P.choose(g, sc, () => null));
  assert.ok(Math.abs(none.uncoveredPx - 390 * 844) < 1e-6);
});

test('the copies of a globe show a plate once each, and the screen is covered across the seam', () => {
  const w = g.map.w, s = 12, at390 = { cam: { s, ox: -10 * s, oy: 0 }, w: 390, h: 300, dpr: 2, copies: [-10 * s, -10 * s + w * s], wrap: true };
  const cells = P.choose(g, at390, all), copies = new Set(cells.map(c => c.copy));
  assert.deepEqual([...copies].sort(), [0, 1]);
  assert.equal(P.cover(g, at390, cells).uncoveredPx, 0);
  assert.ok(P.cellsInView(g, at390, cells[0].at.depth).length < cells.length, 'a plate in both copies is one plate');
});


test('a plate is a source with the plates of its window above it held: gaps above the window do not matter, a gap within it does', () => {
  const at = { depth: d0 + 10, x: 1 << 10, y: 1 << 10 };
  const holding = depths => p => (depths.includes(p.depth) && P.ancestorAt(at, p.depth).x === p.x && P.ancestorAt(at, p.depth).y === p.y ? 7 : null);
  const up = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const around = depths => P.sourceOf(g, at, holding(depths.map(d => d0 + d))).at?.depth - d0;
  assert.equal(around([...up(0, 2), ...up(5, 10)]), 10, 'a gap above the window of the deepest plate');
  assert.equal(around([...up(0, 2), ...up(5, 8), ...up(10, 10)]), 2, 'a gap inside every window: the plates of the base are the source');
  assert.equal(around(up(0, 4)), 4);
  assert.equal(around([...up(0, 10)].filter(d => d !== 4)), 10, 'a gap more than five plates above the deepest (at depth 4 of 10) is outside its window');
});
