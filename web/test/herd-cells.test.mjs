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
  const words = 1 + cells.reduce((n, [, adults]) => n + CW + (adults === null ? 0 : SW), 0) + 2, v = new DataView(new ArrayBuffer(4 * words));
  v.setUint32(0, cells.length, true);
  let at = 1;
  cells.forEach(([id, adults]) => {
    const slot = takersOf([0, 0, 1, 1], [[0, adults]]).cells[0].slots[0];
    const u = (w, x) => v.setUint32(4 * w, x, true), f = (w, x) => v.setFloat32(4 * w, x, true);
    u(at + C.cell, id); f(at + C.west, id); f(at + C.north, 0); f(at + C.east, id + 1); f(at + C.south, 1); u(at + C.slots, adults === null ? 0 : 1);
    const numbers = { ...slot, ...slot.genes };
    if (adults !== null) for (const name of Object.keys(S)) if (name !== 'slot' && name !== 'root') f(at + CW + S[name], numbers[name] ?? 0);
    at += CW + (adults === null ? 0 : SW);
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

// (A record with no members of the kind may post its slot empty, or not at all.)
for (const none of [null, 0]) test(`a kind that came this month and is killed by an edit keeps its slot, its dead above its count, and only the edited cells are made again (before: ${none === null ? 'no slot' : 'an empty slot'})`, () => {
  const { store, take } = storeOf();
  take(read([[0, 40], [1, none]]), 1);
  const came = take(read([[0, 40], [1, 30]]), 2), slots = [0, 1].map(at => came.square(at));
  assert.deepEqual([slots[1][0].was, slots[1][0].is, slots[1][0].top.is], [0, 30, 30]);
  const made = new Map(store.made);
  const killed = take(read([[0, 40], [1, none]]), 2), after = killed.square(1);
  assert.ok([after[0].youngWas, after[0].youngIs].every(Number.isFinite), 'its numbers are numbers, so its bodies have places');
  assert.equal(killed.square(0), slots[0]);
  assert.equal(store.made.get(0), made.get(0), 'the cell the edit did not touch is not made again');
  assert.equal(after.length, 1);
  assert.deepEqual([after[0].row, after[0].was, after[0].is, after[0].top.was, after[0].top.is], [slots[1][0].row, 0, 0, 30, 0]);
});

test('a cell that changed in the month keeps its slots when an edit changes another one', () => {
  const { take } = storeOf();
  take(read([[0, 40], [1, 50]]), 1);
  const month = take(read([[0, 45], [1, 55]]), 2), slots = month.square(0);
  assert.equal(slots[0].top.was, 40);
  assert.equal(take(read([[0, 45], [1, 20]]), 2).square(0), slots);
});
