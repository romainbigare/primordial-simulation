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

test('a missing plate shows its nearest resident ancestor, with the part of it the cell reads', () => {
  const lv = P.levelsAt(g, S * 2), cells = P.choose(g, sc, only(p => p.depth <= lv.fine - 2));
  for (const cell of cells) {
    assert.equal(cell.fine.soft, 2);
    const [a, b, c, d] = cell.fine.uv;
    assert.ok(Math.abs(c - a - 0.25) < 1e-12 && Math.abs(d - b - 0.25) < 1e-12 && a >= 0 && c <= 1);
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

test('a cell that mixes reads the plate and its parent', () => {
  const s = Array.from({ length: 400 }, (_, i) => 100 * 2 ** (i / 100)).find(v => { const m = P.levelsAt(g, v * 2).mix; return m > 0.2 && m < 0.8; });
  const near = screenOf(10, 10, s), lv = P.levelsAt(g, s * 2);
  for (const cell of P.choose(g, near, all)) assert.ok(cell.mix === lv.mix && cell.at.depth === lv.fine && lv.coarse === lv.fine - 1);
  const parents = new Map(P.choose(g, near, p => p.depth).map(c => [P.keyOf(c.at.depth, c.at.x, c.at.y), c]));
  for (const cell of parents.values()) assert.equal(cell.coarse.slot, lv.coarse);
});

test('the coarse source of a cell is the part of the plate it stands in for that the cell covers, whole or stood in for', () => {
  const s = Array.from({ length: 400 }, (_, i) => 100 * 2 ** (i / 100)).find(v => P.levelsAt(g, v * 2).mix > 0.2), near = screenOf(10, 10, s);
  for (const keep of [all, only(p => p.depth <= P.levelsAt(g, s * 2).coarse - 1)]) for (const cell of P.choose(g, near, keep)) {
    const [a, b, c, d] = cell.coarse.uv;
    assert.ok(cell.coarse.soft >= 1 && Math.abs(c - a - 2 ** -cell.coarse.soft) < 1e-12 && Math.abs(d - b - 2 ** -cell.coarse.soft) < 1e-12, `${cell.at.depth}: ${cell.coarse.uv}`);
    assert.ok(a >= 0 && b >= 0 && c <= 1 && d <= 1);
  }
});

test('the copies of a globe show a plate once each, and the screen is covered across the seam', () => {
  const w = g.map.w, s = 12, at390 = { cam: { s, ox: -10 * s, oy: 0 }, w: 390, h: 300, dpr: 2, copies: [-10 * s, -10 * s + w * s], wrap: true };
  const cells = P.choose(g, at390, all), copies = new Set(cells.map(c => c.copy));
  assert.deepEqual([...copies].sort(), [0, 1]);
  assert.equal(P.cover(g, at390, cells).uncoveredPx, 0);
  assert.ok(P.cellsInView(g, at390, cells[0].at.depth).length < cells.length, 'a plate in both copies is one plate');
});

test('the reach of a plate: the levels coarser than the depth shown less one, or the octaves the screen must grow to touch it; none finer or past the ring of its depth', () => {
  const lv = P.levelsAt(g, S * 2), view = P.cellsInView(g, sc, lv.fine)[0];
  assert.equal(P.reach(g, sc, view), 0);
  assert.equal(P.reach(g, sc, P.parentOf(view)), 0, 'a parent shows well');
  assert.equal(P.reach(g, sc, P.parentOf(P.parentOf(view))), 1);
  assert.equal(P.reach(g, sc, P.ancestorAt(view, lv.fine - 4)), 3);
  const [x0, y0, x1] = P.squaresOfPlate(g, view), mid = (sc.w / 2 - sc.copies[0]) / S, beside = Array.from({ length: 12 }, (_, k) => ({ depth: lv.fine, x: view.x + k + 1, y: view.y })).find(p => P.reach(g, sc, p) > 0);
  assert.ok(beside && P.reach(g, sc, beside) <= P.RING_OCTAVES, 'a plate beside the view is in the ring');
  assert.ok(Math.abs(P.reach(g, sc, beside) - Math.log2((P.squaresOfPlate(g, beside)[0] - mid) / (sc.w / (2 * S)))) < 1e-9, 'octaves of growth about the middle');
  assert.equal(P.reach(g, sc, { depth: lv.fine, x: view.x + 40, y: view.y }), Infinity, 'past the ring of the depth shown');
  assert.equal(P.reach(g, sc, P.cellsInView(g, sc, lv.fine + 1)[0]), Infinity, 'finer than the depth shown');
  assert.ok(x1 > x0 && y0 >= 0);
});

test('a cell beside a softer one feathers into its own ancestor of that softness, on that side only', () => {
  const lv = P.levelsAt(g, S * 2), sharp = p => p.depth < lv.fine || p.x % 2 === 0;
  const slotOf = only(sharp), cells = P.feathered(g, P.choose(g, sc, slotOf), slotOf);
  assert.ok(cells.some(c => c.feather !== 0) && cells.some(c => c.feather === 0));
  for (const c of cells) {
    const side = P.activeOf(c).soft;
    if (c.feather === 0) { assert.equal(c.edge.slot, -1); continue; }
    assert.ok(c.edge.soft > side);
    assert.equal(c.feather & P.FEATHER.west, cells.some(o => o.at.x === c.at.x - 1 && o.at.y === c.at.y && P.activeOf(o).soft > side) ? P.FEATHER.west : 0);
    const [a, , e] = c.edge.uv;
    assert.ok(Math.abs(e - a - 2 ** -c.edge.soft) < 1e-12);
  }
});

test('where no ancestor is resident, or the cell has no source, its sides stay hard', () => {
  const lv = P.levelsAt(g, S * 2), slotOf = only(p => p.depth === lv.fine && p.x % 2 === 0);
  assert.ok(P.feathered(g, P.choose(g, sc, slotOf), slotOf).every(c => c.feather === 0));
});

test('the view is held where every plate of the depth shown under it is held, of whatever month', () => {
  const lv = P.levelsAt(g, S * 2), cells = P.cellsInView(g, sc, lv.fine), held = new Set(cells.map(p => P.keyOf(p.depth, p.x, p.y)));
  assert.equal(P.viewHeld(g, sc, p => held.has(P.keyOf(p.depth, p.x, p.y))), true);
  held.delete(P.keyOf(cells[0].depth, cells[0].x, cells[0].y));
  assert.equal(P.viewHeld(g, sc, p => held.has(P.keyOf(p.depth, p.x, p.y))), false, 'one plate of the view is missing');
  assert.equal(P.viewHeld(g, sc, () => false), false);
});
