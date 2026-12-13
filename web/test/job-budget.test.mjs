// How big a job is (web/src/job-budget.ts). Run after `npx tsc -p .`: `node --test test/job-budget.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P } from './plate-kit.mjs';

/** Equal but for the rounding of a division. */
const near = (a, b) => Math.abs(a - b) <= 1e-9 * Math.abs(b);
const F = 1000 / 60, FLOOR = 8 * P.PLATE_SIDE;
/** A budget that has seen steady frames. */
function steady() { const b = new P.JobBudget(); for (let i = 1; i <= 30; i++) b.frame(i * F, 0); return b; }
/** Send a job of the size the budget gives at `at` ms and see it land `ms` ms after (a frame later than the card finished it). */
function run(b, work, key, moving, at, ms) {
  const asked = b.units(work, key, moving), units = asked, s = b.sent(work, key, units, asked, moving, at);
  b.landed(s, at + ms + F);
  return units;
}

test('a job starts at the floor and grows by a quarter while it lands in its target time', () => {
  const b = steady(), first = b.units('plate', 10, true);
  assert.equal(first, FLOOR);
  run(b, 'plate', 10, true, 1000, 1);
  assert.equal(b.units('plate', 10, true), first * 1.25);
});

test('a stalled job shrinks the next to what the target allows of the time it took', () => {
  const b = steady();
  for (let k = 0; k < 8; k++) run(b, 'plate', 10, true, 1000 * k, 1);
  const big = b.units('plate', 10, true);
  run(b, 'plate', 10, true, 9000, 400);
  const next = b.units('plate', 10, true);
  assert.ok(next < big / 50 || next === FLOOR, 'a job that took 400 ms for a 4 ms target holds a hundredth');
  assert.ok(next >= FLOOR);
});

test('the time of a frame is not the time of a job: a job seen at the next frame costs nothing over the frame', () => {
  const b = steady();
  b.landed(b.sent('plate', 10, 1e6, 1e6, false, 0), F);
  assert.ok(b.screenMs(10, 1e6) < 1);
});

test('a job smaller than it might be, for want of work, does not grow the next', () => {
  const b = steady(), first = b.units('beat', 0, false);
  b.landed(b.sent('beat', 0, first / 4, first * 4, false, 0), 1);
  assert.equal(b.units('beat', 0, false), first);
});

test('each work, depth and mode keeps its own size; at rest the target is longer', () => {
  const b = steady();
  run(b, 'plate', 10, false, 0, 8);
  assert.ok(near(b.units('plate', 10, false), FLOOR * 1.25), 'eight ms is within the target at rest');
  run(b, 'plate', 10, true, 100, 8);
  assert.ok(b.units('plate', 10, true) <= FLOOR, 'eight ms is over the target while moving');
  assert.ok(near(b.units('plate', 10, false), FLOOR * 1.25), 'moving did not change the size at rest');
  assert.ok(near(b.units('plate', 9, false), FLOOR * 1.25), 'a depth not met yet starts from the last size of the mode');
  assert.equal(b.units('beat', 0, false), P.PLATE_SIDE ** 2, 'a work not met yet starts at its floor');
  assert.equal(b.units('ground', 0, false), 65536);
});

test('a depth that costs more takes more time for the same pixels', () => {
  const b = steady();
  b.landed(b.sent('plate', 12, 1e6, 1e6, false, 0), 5 * F);
  b.landed(b.sent('plate', 8, 1e6, 1e6, false, 0), 2 * F);
  assert.ok(b.screenMs(12, 1e6) > b.screenMs(8, 1e6) && b.screenMs(8, 1e6) > 0);
  assert.equal(b.screenMs(5, 1e6), 0);
});

test('a beat lights at most the plates the budget holds, the one lit longest ago first, and one at least', () => {
  const lit = new Map([[1, 500], [2, 100], [3, 300], [4, 200]]), age = s => lit.get(s), each = 100;
  assert.deepEqual(P.oldestWithin([1, 2, 3, 4], age, each, 250), [2, 4]);
  assert.deepEqual(P.oldestWithin([1, 2, 3, 4], age, each, 1e9), [2, 4, 3, 1]);
  assert.deepEqual(P.oldestWithin([1, 2, 3, 4], age, each, 10), [2], 'a job is never empty');
});

test('a job the page thread took long to make shrinks the next though the card was quick', () => {
  const b = steady();
  for (let k = 0; k < 16; k++) run(b, 'plate', 10, true, 1000 * k, 1);
  const big = b.units('plate', 10, true), s = b.sent('plate', 10, big, big, true, 9000);
  s.thread = 40;
  b.landed(s, 9000 + F);
  assert.ok(b.units('plate', 10, true) <= big / 9, 'forty ms of thread for a four ms target holds a tenth');
});

test('bytes double while a job takes under half its target, then grow by a quarter', () => {
  const b = steady(), floor = b.units('ground', 0, true);
  run(b, 'ground', 0, true, 1000, 1);
  assert.equal(b.units('ground', 0, true), floor * 2, 'one ms of four: doubles');
  run(b, 'ground', 0, true, 2000, 3);
  assert.equal(b.units('ground', 0, true), floor * 2 * 1.25, 'three ms of four: a quarter');
});

test('after a job that ran 50 times over its target, no job takes more than a few targets, though the card was fast before', () => {
  const b = steady();
  for (let k = 0; k < 12; k++) run(b, 'ground', 0, true, 1000 * k, 0.5);
  const big = b.units('ground', 0, true), perUnit = 200 / big;
  run(b, 'ground', 0, true, 20000, 200);
  let slowest = 0;
  for (let k = 0; k < 40; k++) {
    const asked = b.units('ground', 0, true), ms = asked * perUnit;
    slowest = Math.max(slowest, ms);
    run(b, 'ground', 0, true, 21000 + 1000 * k, ms);
  }
  assert.ok(slowest <= 3 * 4, `the slowest job took ${slowest.toFixed(1)} ms of a 4 ms target`);
});

test('a size that ran over its target caps the growth at half of it, and the cap lifts a step for each job in time at it', () => {
  const b = steady();
  for (let k = 0; k < 10; k++) run(b, 'ground', 0, true, 1000 * k, 0.5);
  const cliff = b.units('ground', 0, true);
  run(b, 'ground', 0, true, 20000, 300);
  let top = 0;
  for (let k = 0; k < 40; k++) { top = Math.max(top, run(b, 'ground', 0, true, 21000 + 1000 * k, 0.5)); if (k === 5) assert.ok(top <= cliff / 2 * 1.25 ** 5, 'the lift is a small step a job'); }
  assert.ok(top > cliff / 2, 'the cap lifts');
});

test('cheap jobs then a cliff: the size of the cliff is not asked twice in a row', () => {
  const b = steady(), cliffAt = 2.7e6, asks = [];
  for (let k = 0; k < 60; k++) {
    const asked = b.units('ground', 0, true), took = asked >= cliffAt ? 300 : 0.5;
    asks.push(asked);
    run(b, 'ground', 0, true, 1000 * k, took);
  }
  for (let k = 1; k < asks.length; k++) assert.ok(!(asks[k] >= cliffAt && asks[k - 1] >= cliffAt), `asked ${asks[k - 1]} then ${asks[k]}`);
  assert.ok(asks.filter(a => a >= cliffAt).length <= 2, 'the cliff is met once or twice in sixty jobs');
});

test('a cap holds for every work, not bytes only', () => {
  const b = steady();
  for (let k = 0; k < 12; k++) run(b, 'plate', 10, true, 1000 * k, 1);
  const big = b.units('plate', 10, true);
  run(b, 'plate', 10, true, 20000, 100);
  for (let k = 0; k < 6; k++) run(b, 'plate', 10, true, 21000 + 1000 * k, 1);
  assert.ok(b.units('plate', 10, true) < big, 'six quick jobs are short of the size that overran');
});

test('the targets of the page thread are the budget\'s: four ms while moving, ten at rest', () => {
  const b = steady();
  assert.equal(b.targetMs(true), 4);
  assert.equal(b.targetMs(false), 10);
});

test('a card that owes time holds the next job to the rest of its target, and a job in time then does not shrink what was learned', () => {
  const b = steady();
  for (let k = 0; k < 8; k++) run(b, 'plate', 10, true, 1000 * k, 1);
  const learned = b.units('plate', 10, true);
  b.frame(31 * F, F + b.targetMs(true) / 2);
  assert.ok(near(b.units('plate', 10, true), Math.max(learned / 2, FLOOR)), 'half the target owed: half the job');
  b.frame(32 * F, F + b.targetMs(true));
  assert.equal(b.units('plate', 10, true), FLOOR, 'all the target owed: the floor');
  b.frame(33 * F, F + b.targetMs(true) / 2);
  run(b, 'plate', 10, true, 9000, 1);
  b.frame(34 * F, 0);
  assert.ok(b.units('plate', 10, true) >= learned, 'a job asked for less and in time leaves what was learned');
});

test('a job that held the page thread over its target cuts the size at once, as a card that was slow', () => {
  const b = steady();
  for (let k = 0; k < 8; k++) run(b, 'ground', 0, true, 1000 * k, 1);
  const big = b.units('ground', 0, true), s = b.sent('ground', 0, big, big, true, 9000);
  s.thread = 46;
  b.landed(s, 9000 + F + 1);
  assert.ok(b.units('ground', 0, true) <= big / 2);
});
