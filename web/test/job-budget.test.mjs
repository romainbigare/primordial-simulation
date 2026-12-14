// How big a job is (web/src/job-budget.ts). Run after `npx tsc -p .`: `node --test test/job-budget.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P } from './plate-kit.mjs';

const F = 1000 / 60;
/** A budget that has seen steady frames. */
function steady() { const b = new P.JobBudget(); for (let i = 1; i <= 30; i++) b.frame(i * F); return b; }
/** Send a job of the size the budget gives and see its fence signalled `ms` ms after (a frame later than the card finished it). */
function run(b, work, moving, ms) {
  const units = b.units(work, moving);
  b.landed(b.sent(work, units, moving), ms + F);
  return units;
}

test('a job holds what its target time allows at the estimated cost: 100 ms a megapixel of plates, 4 ms a megabyte; less while the view moves', () => {
  const b = steady();
  assert.equal(b.units('plate', false), 1e5);
  assert.equal(b.units('plate', true), 4e4);
  assert.equal(b.units('detail', false), 2.5e6);
  assert.equal(b.units('detail', true), 1e6);
});

test('a job is never smaller than its work\'s floor', () => {
  const b = steady();
  for (let k = 0; k < 20; k++) for (const work of ['plate', 'decide', 'beat', 'animals']) run(b, work, true, 400);
  assert.equal(b.units('plate', true), 8 * P.PLATE_SIDE);
  assert.equal(b.units('decide', true), 1024);
  assert.equal(b.units('beat', true), P.PLATE_SIDE ** 2);
  assert.equal(b.units('animals', true), 65536);
});

test('a job that ran over its target twice halves the next of its work; each job in time brings it back, never over the whole', () => {
  const b = steady(), whole = b.units('detail', true);
  run(b, 'detail', true, 9);
  assert.equal(b.units('detail', true), whole / 2);
  run(b, 'detail', true, 9);
  assert.equal(b.units('detail', true), whole / 4);
  run(b, 'detail', true, 4);
  assert.equal(b.units('detail', true), whole / 4 * 1.25);
  for (let k = 0; k < 20; k++) run(b, 'detail', true, 1);
  assert.equal(b.units('detail', true), whole);
  assert.equal(b.units('plate', true), 4e4, 'another work is untouched');
});

test('a job that took its target, or a little over, is not an overrun', () => {
  const b = steady();
  run(b, 'plate', false, 10);
  run(b, 'plate', false, 19);
  assert.equal(b.units('plate', false), 1e5);
});

test('the time of a frame is not the time of a job: a job seen at the next frame costs nothing over the frame', () => {
  const b = steady();
  b.landed(b.sent('plate', 1e6, false), F);
  assert.equal(b.units('plate', false), 1e5);
});

test('a job the page thread took long to make halves the next though the card was quick', () => {
  const b = steady(), s = b.sent('plate', b.units('plate', true), true);
  s.thread = 40;
  b.landed(s, F);
  assert.equal(b.units('plate', true), 2e4);
});

test('a screenful of plates costs the estimate, and more where the card overran', () => {
  const b = steady();
  assert.equal(b.screenMs(1e6), 100);
  run(b, 'plate', false, 100);
  assert.equal(b.screenMs(1e6), 200);
  for (let k = 0; k < 40; k++) run(b, 'plate', false, 100);
  assert.equal(b.screenMs(1e6), 6400, 'at most 64 times the estimate');
});

test('the targets of the page thread are the budget\'s: four ms while moving, ten at rest', () => {
  const b = steady();
  assert.equal(b.targetMs(true), 4);
  assert.equal(b.targetMs(false), 10);
});

test('a beat lights at most the plates the budget holds, the one lit longest ago first, and one at least', () => {
  const lit = new Map([[1, 500], [2, 100], [3, 300], [4, 200]]), age = s => lit.get(s), each = 100;
  assert.deepEqual(P.oldestWithin([1, 2, 3, 4], age, each, 250), [2, 4]);
  assert.deepEqual(P.oldestWithin([1, 2, 3, 4], age, each, 1e9), [2, 4, 3, 1]);
  assert.deepEqual(P.oldestWithin([1, 2, 3, 4], age, each, 10), [2], 'a job is never empty');
});
