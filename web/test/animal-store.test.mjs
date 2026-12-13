// The animals' store, its pure parts (web/src/animal-plan.ts): what a pack costs, which size an animal is drawn from, which packs the array is to hold.
// Run after `npx tsc -p .`: `node --test test/animal-store.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { SIZES, ROOM_FILL, costsOf, cellsOfPack, sizeDrawn, sizeNeeded, plan } = new Function(`${plain('animal-plan')}\nreturn { SIZES, ROOM_FILL, costsOf, cellsOfPack, sizeDrawn, sizeNeeded, plan };`)();

/** An animal baked at the four sizes: a base pack of cells 10..13 and 20, a run pack of cells 14..15; a pack costs `box` texels of boxes at its size, 4 of edges, 6 cells. */
const animal = (box, run = true) => ({
  name: 'a', first: 0, cells: 21, sizes: SIZES,
  packs: { base: [[10, 4], [20, 1]], ...(run ? { run: [[14, 2]] } : {}) },
  cost: { base: SIZES.map(s => [box * s, 4, 6]), ...(run ? { run: SIZES.map(s => [box * s / 2, 2, 3]) } : {}) },
});

test('a pack costs its boxes, the clear texels about its cells and nothing where the animal has no such pack', () => {
  const costs = costsOf([animal(10), animal(10, false)], 8);
  assert.equal(costs.texels(0, 'base', 1), 10 * SIZES[1] + 8 * 4 + 64 * 6);
  assert.equal(costs.texels(0, 'run', 0), 10 * SIZES[0] / 2 + 8 * 2 + 64 * 3);
  assert.equal(costs.texels(1, 'run', 0), 0);
  assert.equal(costs.hasRun(0), true);
  assert.equal(costs.hasRun(1), false);
  assert.equal(costs.largest(0), SIZES.length - 1);
  assert.equal(costs.texels(0, 'base', 99), costs.texels(0, 'base', SIZES.length - 1));
});

test('the cells of a pack are those of its ranges, in the bake\'s order', () => {
  assert.deepEqual(cellsOfPack(animal(1), 'base'), [10, 11, 12, 13, 20]);
  assert.deepEqual(cellsOfPack(animal(1), 'run'), [14, 15]);
  assert.deepEqual(cellsOfPack(animal(1, false), 'run'), []);
});

test('an animal is drawn from the smallest size held that it needs, else the largest held, else none', () => {
  assert.equal(sizeDrawn([0, 2, 3], 1), 2);
  assert.equal(sizeDrawn([0, 2, 3], 2), 2);
  assert.equal(sizeDrawn([0, 1], 3), 1);
  assert.equal(sizeDrawn([], 0), undefined);
});

test('the plan keeps the smallest size of every kind, serves the largest on the screen first and steps a size down where the room is short', () => {
  const costs = costsOf([animal(10), animal(10), animal(10)], 8), most = () => 3;
  const big = SIZES.length - 1, full = costs.texels(0, 'base', big) + costs.texels(0, 'run', big);
  const roomy = plan([{ ent: 0, px: 1000, run: true }, { ent: 1, px: 30, run: false }], [2], costs, 10 * full / ROOM_FILL, most);
  assert.deepEqual(roomy.floors, [2]);
  assert.deepEqual(roomy.wants.map(w => [w.ent, w.pack, w.size]), [[0, 'base', big], [0, 'run', big], [1, 'base', sizeNeeded(30, big)]]);
  const tight = plan([{ ent: 0, px: 1000, run: true }, { ent: 1, px: 1000, run: false }], [], costs, (2 * costs.texels(0, 'base', big)) / ROOM_FILL, most);
  assert.equal(tight.wants[0].size, big);
  assert.ok(tight.wants.find(w => w.ent === 1).size < big);
  assert.ok(tight.wants.reduce((n, w) => n + costs.texels(w.ent, w.pack, w.size), 0) <= 2 * costs.texels(0, 'base', big));
});

test('an animal over the largest size a card loads is capped, and one below no size is not asked for', () => {
  const costs = costsOf([animal(10), animal(10)], 8);
  const p = plan([{ ent: 0, px: 1000, run: false }, { ent: 1, px: 1000, run: false }], [], costs, 1e9, ent => (ent === 0 ? 1 : -1));
  assert.deepEqual(p.wants.map(w => [w.ent, w.size]), [[0, 1]]);
});
