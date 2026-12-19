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
  b.landed(b.sent(work, units, pace), ms + F, true);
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
  b.landed(b.sent('plate', 1e6, 0), F, false);
  assert.equal(b.units('plate', 0), 1e5);
});

test('a job the page thread took long to make halves the next though the card was quick', () => {
  const b = steady(), s = b.sent('plate', b.units('plate', 1), 1);
  s.thread = 40;
  b.landed(s, F, false);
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

test('water jobs prefer visible area and give old plates a turn within budget', () => {
  const lit = new Map([[1, 900], [2, 100], [3, 800], [4, 200]]), area = new Map([[1, 100], [2, 1], [3, 50], [4, 2]]);
  const pick = limit => P.waterWithin([1, 2, 3, 4], s => lit.get(s), s => area.get(s), 1000, 500, 100, limit);
  assert.deepEqual(pick(250), [2, 4]);
  assert.deepEqual(pick(1e9), [2, 4, 1, 3]);
  assert.deepEqual(pick(10), [2]);
});

test('a late first poll still reduces work, idle gaps do not count as missed deadlines', () => {
  const b = steady(), s = b.sent('plate', 100000, 0);
  assert.equal(b.frame(700), true);
  b.landed(s, 200, false);
  assert.equal(b.units('plate', 0), 50000);
  assert.equal(b.frame(5000, false), false);
});

test('hardware timings distinguish fixed pass overhead from per-pixel work', () => {
  const b = steady();
  for (const units of [20000, 80000, 20000, 80000]) b.measured(b.sent('plate', units, 0), 1 + units / 20000);
  assert.ok(Math.abs(b.units('plate', 0) - 180000) < 1);
  assert.equal(b.units('detail', 0), 2.5e6);
});

test('a late screen alone limits work temporarily without charging it to GPU throughput', () => {
  const b = steady(), before = b.units('detail', 0);
  b.frame(600);
  assert.equal(b.units('detail', 0), before / 2);
  assert.equal(b.msPerMp(), 100);
  for (let i = 1; i <= 4; i++) b.frame(600 + i * F);
  assert.equal(b.units('detail', 0), before);
});

test('late screen callbacks cannot drive a first-poll plate down to the minimum slice', () => {
  const b = steady();
  let now = 500;
  for (let i = 0; i < 120; i++) {
    const units = b.units('plate', 1), job = b.sent('plate', units, 1);
    job.thread = 1;
    now += 60;
    b.frame(now);
    assert.ok(b.landed(job, 60, false) > 40, 'the animation still sees the late frame');
  }
  assert.equal(b.units('plate', 1), 20000);
  assert.equal(b.msPerMp(), 100);
  for (let i = 1; i <= 4; i++) b.frame(now + i * F);
  assert.equal(b.units('plate', 1), 40000);
});

test('speculative worker and drawing work share a rolling allowance', () => {
  const b = new P.JobBudget();
  assert.equal(b.speculate('ground:1', 20, 100), true);
  assert.equal(b.speculate('ground:1', 20, 101), true, 'replanning does not charge again');
  assert.equal(b.speculate('plate:1', 20, 102), true);
  assert.equal(b.speculate('ground:2', 1, 103), false);
  assert.equal(b.speculationWait(103), 997);
  assert.equal(b.speculationWait(1100), 2);
  b.speculationWake();
  assert.equal(b.speculate('ground:2', 1, 1100), true);
  assert.equal(b.speculationWait(1100), Infinity);
});

test('late frames reduce speculative admission and timely frames restore it', () => {
  const b = new P.JobBudget();
  b.frame(100);
  b.frame(200);
  assert.equal(b.speculate('ground:1', 20, 200), true);
  assert.equal(b.speculate('plate:1', 1, 200), false);
  for (let i = 1; i <= 4; i++) b.frame(200 + i * F);
  assert.equal(b.speculate('plate:1', 20, 300), true);
});

test('an indivisible speculative job above the maximum charge is refused', () => {
  const b = new P.JobBudget();
  assert.equal(b.speculate('ground:slow', 21, 100), false);
  assert.equal(b.speculationWait(100), Infinity);
  assert.equal(b.speculate('plate:small', 10, 100), true);
});
