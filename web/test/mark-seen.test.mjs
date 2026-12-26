// When a blow's mark counts as seen. Run after `npx tsc -p .`: `node --test test/mark-seen.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

// (The screen's cells and their plates are made up: each cell is a square of its own, and reads the slots listed for it.)
const { markSeen } = new Function('shownSlots', 'drawCells', 'contributingSlots', 'squaresOfPlate', 'overlaps',
  `${plain('mark-seen')}\nreturn { markSeen };`)(
  (_st, _g, incoming) => incoming,
  (_g, field, incoming) => field.cells.map(c => ({ ...c, slots: incoming ? c.next : c.slots })),
  c => c.slots,
  (_g, at) => [at.x, at.y, at.x + 1, at.y + 1],
  (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]);

const MARK = { under: [0.8, 0.3, 1.2, 0.7], places: 3, seed: 5 };
const screen = (cells, marks, fading = false) => ({
  grid: {}, sharp: { field: { cells } }, versions: { shown: {}, fading: () => fading }, store: { slot: n => ({ marks: marks[n] === 1 ? [{ seed: 5, path: Array(3) }] : [{ seed: 4, path: Array(3) }, { seed: 5, path: Array(2) }] }) },
});
const cell = (x, slots, next = slots) => ({ at: { x, y: 0 }, slots, next });

test('a mark is seen once every plate read under it is of a version that lists it, as long as it was named', () => {
  const cells = [cell(0, [0, 1]), cell(1, [2]), cell(5, [3])];
  assert.equal(markSeen(screen(cells, [1, 1, 0, 0]), MARK), false);
  assert.equal(markSeen(screen(cells, [1, 1, 1, 0]), MARK), true, 'a plate away from the mark does not count');
  assert.equal(markSeen(screen([cell(0, []), cell(1, [2])], [0, 0, 1]), MARK), false, 'a cell with no plate shows no mark');
  assert.equal(markSeen(screen([cell(5, [3])], [0, 0, 0, 1]), MARK), false, 'a mark off the screen is not seen');
});

test('while a fade runs, the plates of both versions must hold the mark', () => {
  const cells = [cell(0, [0], [1]), cell(1, [0], [1])];
  assert.equal(markSeen(screen(cells, [1, 0], true), MARK), false);
  assert.equal(markSeen(screen(cells, [0, 1], true), MARK), false);
  assert.equal(markSeen(screen(cells, [1, 1], true), MARK), true);
});
