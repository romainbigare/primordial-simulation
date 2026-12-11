// The list of lines the lines' layer draws (web/src/line-list.ts). Run after `npx tsc -p .`: `node --test test/lines.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { LineList, LINES_ACROSS, LINE_TEXELS, LINE_FADE_S, REAL_WRAP_S, LINE_WAY } = new Function(`${['layout', 'line-list'].map(plain).join('\n')}\nreturn { LineList, LINES_ACROSS, LINE_TEXELS, LINE_FADE_S, REAL_WRAP_S, LINE_WAY };`)();
const SEG = 4 * LINE_TEXELS;
const line = (key, points, extra = {}) => ({ key, points, seed: 0.25, used: 0.5, animal: 0, kind: LINE_WAY, ...extra });
const seg = (list, i) => Array.from(list.data.slice(i * SEG, (i + 1) * SEG));

test('a line is cut into segments that know their neighbours, their distance along the line and its length', () => {
  const list = new LineList();
  list.replace([line('a', [[100, 100], [103, 100], [103, 104]])], 10);
  assert.equal(list.segments, 2);
  // The origin is the middle of the box of the points, so the numbers stay small far from the map's corner.
  assert.deepEqual(list.origin, [101.5, 102]);
  const [a, b] = [seg(list, 0), seg(list, 1)];
  // First: from (100,100) to (103,100); no point before it (its own start), the point after is the next end.
  assert.deepEqual(a.slice(0, 8), [-1.5, -2, 1.5, -2, -1.5, -2, 1.5, 2]);
  assert.deepEqual(a.slice(8, 12), [0, 3, 7, 0.25]);
  // Second: its point before is the first's start, and it ends the line.
  assert.deepEqual(b.slice(0, 8), [1.5, -2, 1.5, 2, -1.5, -2, 1.5, 2]);
  assert.deepEqual(b.slice(8, 12), [3, 7, 7, 0.25]);
  // The two share the joint's three points, so they cut along one line.
  assert.deepEqual(a.slice(2, 4), b.slice(0, 2));
  assert.deepEqual(b.slice(4, 6), a.slice(0, 2));
  assert.equal(a[12], 0.5);
  assert.equal(a[13], 10);
  assert.equal(a[14], -1);
  assert.equal(a[15], LINE_WAY);
});

test('a set that holds the same lines changes nothing; a changed line goes and a new one comes, fading over LINE_FADE_S', () => {
  const list = new LineList(), keep = line('keep', [[0, 0], [10, 0]]);
  list.replace([keep, line('old', [[0, 5], [10, 5]])], 0);
  list.due = false;
  list.replace([keep, line('old', [[0, 5], [10, 5]])], 1);
  assert.equal(list.due, false, 'the same lines: no change');
  list.replace([keep, line('new', [[0, 9], [10, 9]])], 5);
  assert.equal(list.due, true);
  const born = Array.from({ length: list.segments }, (_, i) => seg(list, i).slice(13, 15));
  assert.equal(born.length, 3, 'the line that goes is kept to fade out');
  assert.ok(born.some(b => b[0] === 0 && b[1] === -1), 'the line that stays keeps its birth');
  assert.ok(born.some(b => b[0] === 0 && b[1] === 5), 'the old line goes at the time of the set');
  assert.ok(born.some(b => b[0] === 5 && b[1] === -1), 'the new line is born then');
  // Not settled before its fade is over, and then the old line is dropped and the others stand whole.
  list.due = false;
  list.settle(5 + LINE_FADE_S / 2);
  assert.equal(list.due, false);
  list.settle(5 + LINE_FADE_S + 0.5);
  assert.equal(list.due, true);
  assert.equal(list.segments, 2);
  for (let i = 0; i < 2; i++) assert.deepEqual(seg(list, i).slice(13, 15), [-1, -1]);
});

test('the clock\'s wrap does not bring a settled line in again, and a settle is found across the wrap', () => {
  const list = new LineList();
  list.replace([line('a', [[0, 0], [1, 0]])], REAL_WRAP_S - 0.5);
  list.settle(0.9);
  assert.equal(list.due, true);
  assert.deepEqual(seg(list, 0).slice(13, 15), [-1, -1]);
});

test('the list grows by doubling and holds no more than its most', () => {
  const list = new LineList(), first = list.capacity;
  const points = Array.from({ length: LINES_ACROSS * first + 50 }, (_, i) => [i, (i % 2) * 3]);
  list.replace([line('long', points)], 0);
  assert.equal(list.capacity, first * 2);
  assert.equal(list.segments, points.length - 1);
  assert.equal(list.data.length, list.capacity * LINES_ACROSS * SEG);
});
