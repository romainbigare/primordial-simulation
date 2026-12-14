// How big a job is (web/src/job-budget.ts). Run after `npx tsc -p .`: `node --test test/job-budget.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P } from './plate-kit.mjs';

const F = 1000 / 60;
/** A budget that has seen steady frames. */
function steady() { const b = new P.JobBudget(); for (let i = 1; i <= 30; i++) b.frame(i * F); return b; }
/** Send a job of the size the budget gives and see its fence signalled `ms` ms after (a frame later than the card finished it). */
function run(b, work, pace, ms) {
  const units = b.units(work, pace);
  b.landed(b.sent(work, units, pace), ms + F);
  return units;
}

test('a job holds what its target time allows at the estimated cost: 100 ms a megapixel of plates, 4 ms a megabyte; less while the view moves', () => {
  const b = steady();
  assert.equal(b.units('plate', 0), 1e5);
  assert.equal(b.units('plate', 1), 4e4);
  assert.equal(b.units('detail', 0), 2.5e6);
  assert.equal(b.units('detail', 1), 1e6);
});

test('a job is never smaller than its work\'s floor', () => {
  const b = steady();
  for (let k = 0; k < 20; k++) for (const work of ['plate', 'beat', 'animals']) run(b, work, 1, 400);
  assert.equal(b.units('plate', 1), 8 * P.PLATE_SIDE);
  assert.equal(b.units('beat', 1), P.PLATE_SIDE ** 2);
  assert.equal(b.units('animals', 1), 65536);
});

test('a job that ran over its target twice halves the next of its work; each job in time brings it back, never over the whole', () => {
  const b = steady(), whole = b.units('detail', 1);
  run(b, 'detail', 1, 9);
  assert.equal(b.units('detail', 1), whole / 2);
  run(b, 'detail', 1, 9);
  assert.equal(b.units('detail', 1), whole / 4);
  run(b, 'detail', 1, 4);
  assert.equal(b.units('detail', 1), whole / 4 * 1.25);
  for (let k = 0; k < 20; k++) run(b, 'detail', 1, 1);
  assert.equal(b.units('detail', 1), whole);
  assert.equal(b.units('plate', 1), 4e4, 'another work is untouched');
});

test('a job that took its target, or a little over, is not an overrun', () => {
  const b = steady();
  run(b, 'plate', 0, 10);
  run(b, 'plate', 0, 19);
  assert.equal(b.units('plate', 0), 1e5);
});

test('the time of a frame is not the time of a job: a job seen at the next frame costs nothing over the frame', () => {
  const b = steady();
  b.landed(b.sent('plate', 1e6, 0), F);
  assert.equal(b.units('plate', 0), 1e5);
});

test('a job the page thread took long to make halves the next though the card was quick', () => {
  const b = steady(), s = b.sent('plate', b.units('plate', 1), 1);
  s.thread = 40;
  b.landed(s, F);
  assert.equal(b.units('plate', 1), 2e4);
});

test('a screenful of plates costs the estimate, and more where the card overran', () => {
  const b = steady();
  assert.equal(b.screenMs(1e6), 100);
  run(b, 'plate', 0, 100);
  assert.equal(b.screenMs(1e6), 200);
  for (let k = 0; k < 40; k++) run(b, 'plate', 0, 100);
  assert.equal(b.screenMs(1e6), 6400, 'at most 64 times the estimate');
});

test('the targets of the page thread are the budget\'s: ten ms at rest, four at full pace, between them by the pace', () => {
  const b = steady();
  assert.equal(b.targetMs(1), 4);
  assert.equal(b.targetMs(0), 10);
  assert.equal(b.targetMs(0.5), 7);
  assert.equal(b.units('plate', 0.5), 7e4, 'a job holds what its target allows');
});

test('a beat lights at most the plates the budget holds, the one lit longest ago first, and one at least', () => {
  const lit = new Map([[1, 500], [2, 100], [3, 300], [4, 200]]), age = s => lit.get(s), each = 100;
  assert.deepEqual(P.oldestWithin([1, 2, 3, 4], age, each, 250), [2, 4]);
  assert.deepEqual(P.oldestWithin([1, 2, 3, 4], age, each, 1e9), [2, 4, 3, 1]);
  assert.deepEqual(P.oldestWithin([1, 2, 3, 4], age, each, 10), [2], 'a job is never empty');
});
