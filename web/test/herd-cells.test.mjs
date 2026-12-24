// The animals' table belongs to cells (web/src/herd-cells.ts): a cell is made when it is asked for and kept while what it is made from is the
// same, so a frame of the world makes again only what changed. Run after `npx tsc -p .`: `node --test test/herd-cells.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { walkOf, takersOf } from './kit.mjs';

const walk = walkOf();
const CELL_M = 2000, W = 4, SHAPE = { w: W, h: W, cellM: CELL_M, slots: 8 }, NOW = 100;
/** The words of the list of the cells `cells` (each: its number, west edge and the adults of its one slot), no lots, no kills. */
function bytesOf(cells) {
  const { HERD_CELL: C, HERD_SLOT: S, HERD_CELL_WORDS: CW, HERD_SLOT_WORDS: SW } = walk;
  const words = 1 + cells.length * (CW + SW) + 2, v = new DataView(new ArrayBuffer(4 * words));
  v.setUint32(0, cells.length, true);
  cells.forEach(([id, adults], i) => {
    const at = 1 + i * (CW + SW), slot = takersOf([0, 0, 1, 1], [[0, adults]]).cells[0].slots[0];
    const u = (w, x) => v.setUint32(4 * w, x, true), f = (w, x) => v.setFloat32(4 * w, x, true);
    u(at + C.cell, id); f(at + C.west, id); f(at + C.north, 0); f(at + C.east, id + 1); f(at + C.south, 1); u(at + C.slots, 1);
    const numbers = { ...slot, ...slot.genes };
    for (const name of Object.keys(S)) if (name !== 'slot' && name !== 'root') f(at + CW + S[name], numbers[name] ?? 0);
  });
  return new Uint8Array(v.buffer);
}
const read = cells => walk.readTakers(bytesOf(cells));
const storeOf = () => {
  const store = new walk.CellStore(), ways = new walk.WayIndex(() => null);
  return { store, take: (takers, month) => store.take(takers, month, SHAPE, ways) };
};

test('a cell of the same bytes as in the list before is the same record', () => {
  const a = read([[0, 40], [1, 50]]), b = read([[0, 40], [1, 49]]);
  assert.equal(b.cells[0], a.cells[0]);
  assert.notEqual(b.cells[1], a.cells[1]);
});

test('with nothing asked, nothing is made', () => {
  const { store, take } = storeOf();
  take(read([[0, 40], [1, 50]]), 1);
  take(read([[0, 40], [1, 49]]), 2);
  assert.equal(store.made.size, 0);
});

test('after a frame where one cell changed, every other cell keeps its slots and its groups, with their plans', () => {
  const { take } = storeOf(), tables = new walk.Timetables();
  const first = take(read([[0, 40], [1, 50]]), 1), t = tables.of(first, walk.OPEN_NAV, NOW);
  const slots = [0, 1].map(at => first.square(at)), before = walk.groupsOf(t, 0, 0, 2, 1);
  before.forEach(g => assert.ok(g.settle(NOW)));
  const plans = new Map(before.map(g => [g, g.planAt(NOW)]));
  // (The same month: an edit's frame.)
  const next = take(read([[0, 40], [1, 45]]), 1);
  assert.equal(tables.of(next, walk.OPEN_NAV, NOW + 1), t, 'one timetable follows the world');
  const after = walk.groupsOf(t, 0, 0, 2, 1);
  assert.equal(next.square(0), slots[0], 'the slots of the cell that did not change');
  assert.notEqual(next.square(1), slots[1]);
  assert.equal(next.square(1)[0].is, 45);
  assert.equal(next.square(1)[0].was, 50, 'the month\'s list before stays the one of the month before: the first list of the world');
  const still = after.filter(g => g.square === 0);
  assert.ok(still.length > 0 && still.every(g => plans.has(g) && g.planAt(NOW) === plans.get(g)));
  assert.ok(after.filter(g => g.square === 1).every(g => plans.has(g)), 'the groups of the cell that changed go on');
});

test('a member named dead and an undo make only their own cell again', () => {
  const { store, take } = storeOf(), list = read([[0, 40], [1, 50]]);
  take(list, 1);
  store.holes.name(0, 0, 0, 3, NOW, 7);
  const next = take(read([[0, 40], [1, 50]]), 1);
  const named = [0, 1].map(at => next.square(at));
  assert.equal(named[0][0].top.is, 41, 'the count of the frame after has it dead: the hole stands among the ranks');
  store.holes.undo(7);
  assert.equal(next.square(1), named[1]);
  assert.notEqual(next.square(0), named[0]);
  assert.equal(next.square(0)[0].top.is, 40);
});
