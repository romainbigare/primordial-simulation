// The long ways' joining, rounding and riders (web/src/way-join.ts, riders.ts). Run after `npx tsc -p .`: `node --test test/way-join.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ANIMALS, plain, takersOf } from './kit.mjs';

const mod = new Function(`${['layout', 'walk/walk-seed', 'way-join'].map(plain).join('\n')}\nreturn { joinWays, round, chainLines, usedOf };`)();
const riders = new Function(`${['layout', 'riders'].map(plain).join('\n')}\nreturn { pointAlong, riderShare, riderPlans, RIDER_LOOP_S, polylineLength };`)();
const way = (from, to, perYear = 1, root = 0) => ({ from, to, root, perYear });

test('edges that follow each other are one chain in the direction the herds went, each edge used once', () => {
  const chains = mod.joinWays([way(2, 3), way(1, 2), way(0, 1), way(5, 6)]);
  assert.deepEqual(chains.map(c => c.cells), [[0, 1, 2, 3], [5, 6]]);
  assert.deepEqual(chains[0].perYear, [1, 1, 1]);
});

test('at a branch the chain goes on by the strongest edge out; the others start their own chains, and a loop is a chain too', () => {
  const chains = mod.joinWays([way(0, 1, 8), way(1, 2, 2), way(1, 3, 16), way(7, 8, 4), way(8, 7, 4)]);
  assert.deepEqual(chains.map(c => c.cells), [[0, 1, 3], [7, 8, 7], [1, 2]]);
  const used = chains.reduce((n, c) => n + c.perYear.length, 0);
  assert.equal(used, 5, 'every edge is in one chain');
});

test('kinds are joined apart, and the same ways give the same chains whatever their order', () => {
  const list = [way(0, 1, 4, 1), way(1, 2, 4, 0), way(1, 2, 4, 1), way(0, 1, 4, 0)];
  const a = mod.joinWays(list), b = mod.joinWays([...list].reverse());
  assert.deepEqual(a, b);
  assert.deepEqual(a.map(c => [c.root, c.cells]), [[0, [0, 1, 2]], [1, [0, 1, 2]]]);
});

test('corner cutting keeps the ends, takes a quarter of each segment and never follows the corner', () => {
  const p = [[0, 0], [8, 0], [8, 8]];
  const r = mod.round(p, 1);
  assert.deepEqual(r, [[0, 0], [6, 0], [8, 2], [8, 8]]);
  const two = mod.round(p, 2);
  assert.deepEqual([two[0], two[two.length - 1]], [[0, 0], [8, 8]]);
  assert.ok(two.every(([x, y]) => !(x === 8 && y === 0)), 'the corner itself is cut off');
  assert.deepEqual(mod.round([[0, 0], [1, 1]]), [[0, 0], [1, 1]]);
});

test('a line goes through the place of each cell and breaks where a cell has none', () => {
  const places = { 0: [0, 0], 1: [10, 0], 3: [30, 5], 4: [40, 5] };
  const chain = { root: 0, cells: [0, 1, 2, 3, 4], perYear: [4, 4, 4, 4] };
  const lines = mod.chainLines(chain, c => places[c] ?? null, () => 7);
  assert.equal(lines.length, 2, 'cell 2 is unknown: two lines');
  assert.deepEqual([lines[0].points[0], lines[0].points.at(-1)], [[0, 0], [10, 0]]);
  assert.deepEqual([lines[1].points[0], lines[1].points.at(-1)], [[30, 5], [40, 5]]);
  assert.equal(lines[0].animal, 7);
  assert.equal(lines[0].used, mod.usedOf(4));
  assert.deepEqual(mod.chainLines(chain, c => places[c] ?? null, () => 7), lines, 'the same input gives the same lines');
});

test('a rider stands on its line, goes pointAlong and back in the loop, and the weaker of two close riders is not drawn', () => {
  const line = { key: 'a', points: [[0, 0], [100, 0], [100, 100]], seed: 0, used: 0.5, animal: 3, kind: 0 };
  assert.equal(riders.polylineLength(line.points), 200);
  assert.deepEqual(riders.pointAlong(line.points, 150), [100, 50]);
  assert.deepEqual(riders.pointAlong(line.points, 1e9), [100, 100]);
  const L = riders.RIDER_LOOP_S;
  assert.equal(riders.riderShare(0, 0), 0);
  assert.equal(riders.riderShare(L / 4, 0), 0.5);
  assert.equal(riders.riderShare(L / 2, 0), 1);
  assert.ok(Math.abs(riders.riderShare(L * 0.75, 0) - 0.5) < 1e-12 && riders.riderShare(L, 0) < 1e-12);
  const view = [-1e3, -1e3, 1e3, 1e3], lengths = new WeakMap();
  const [one] = riders.riderPlans([line], view, L / 4, 10, lengths);
  assert.deepEqual([one.x, one.y], [100, 0]);
  const near = { ...line, key: 'b', points: [[0, 5], [100, 5], [100, 105]], used: 0.1 };
  const both = riders.riderPlans([near, line], view, L / 4, 20, lengths);
  assert.equal(both.length, 1, 'the weaker is not drawn');
  assert.equal(both[0].y, 0);
  assert.equal(riders.riderPlans([line], [500, 500, 600, 600], L / 4, 10, lengths).length, 0, 'a rider out of view is not drawn');
});

const MODULES = ['layout', 'data', 'fields', 'earth', 'between', 'animal-form', 'kills', 'walk/walk-types', 'walk/walk-seed', 'walk/walk-budget', 'walk/walk-kinds', 'walk/walk-layout', 'walk/walk-census', 'herds', 'walk/walk-route', 'walk/walk-spec', 'walk/walk-day', 'walk/walk-places', 'walk/walk-bouts', 'walk/walk-gait', 'walk/walk-group', 'walk/walk-chase', 'walk/walk-chases', 'walk/walk-timetable', 'herd-places'];
const signs = new Function('ANIMALS', `${MODULES.map(plain).join('\n')}\nreturn { cellPoint, coarseHerds };`)(ANIMALS);

test('the point a line goes through in a cell is the point the herd\'s sign stands at', () => {
  const taker = takersOf([4, 6, 8, 10], [[0, 50], [3, 40]]), cell = taker.cells[0], cellM = 2000, w = 32;
  const wet = new Uint8Array(w * w);
  wet[6 * w + 4] = 1; wet[7 * w + 5] = 1;
  for (const wetNow of [null, wet]) {
    const herds = signs.coarseHerds(taker.cells, wetNow, w, cellM);
    for (const slot of [0, 3]) {
      const { at, home } = signs.cellPoint(cell, slot, wetNow, w, cellM), herd = herds.find(h => h.sx === at[0] && h.sy === at[1]);
      assert.ok(herd, `a herd of slot ${slot} stands in the square the point says`);
      assert.deepEqual(herd.home, home);
    }
  }
});
