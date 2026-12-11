// The long ways' joining, rounding and riders (web/src/way-join.ts). Run after `npx tsc -p .`: `node --test test/way-join.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ANIMALS, plain, takersOf } from './kit.mjs';

const mod = new Function(`${['layout', 'walk/walk-seed', 'way-join'].map(plain).join('\n')}\nreturn { joinWays, round, chainLines, usedOf, crossesWet, runsOf };`)();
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

test('no line crosses the sea: a segment over a wet square cuts the line, a shore point does not', () => {
  const w = 6, cellM = 100, wet = new Uint8Array(w * w);
  for (let y = 0; y < w; y++) wet[y * w + 3] = 1;
  assert.equal(mod.crossesWet(wet, w, cellM, [50, 50], [250, 50]), false, 'dry both ends of the way');
  assert.equal(mod.crossesWet(wet, w, cellM, [250, 50], [450, 50]), true, 'across the wet column');
  assert.equal(mod.crossesWet(wet, w, cellM, [250, 50], [290, 150]), false, 'dry squares only');
  const chain = { root: 0, cells: [0, 1, 2], perYear: [4, 4] }, places = { 0: [50, 50], 1: [250, 150], 2: [450, 250] };
  const blocked = (a, b) => mod.crossesWet(wet, w, cellM, a, b);
  const lines = mod.chainLines(chain, c => places[c], () => 0, blocked);
  for (const l of lines) for (let i = 1; i < l.points.length; i++) assert.equal(blocked(l.points[i - 1], l.points[i]), false);
  assert.ok(lines.length >= 1 && lines.every(l => l.points.every(p => p[0] < 300) || l.points.every(p => p[0] >= 300)), 'no piece spans the wet column');
  assert.ok(new Set(lines.map(l => l.key)).size === lines.length, 'the pieces have their own keys');
});
