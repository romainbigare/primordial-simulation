// The gears (web/src/gear-law.ts), how the worker keeps them (worker-pace.ts) and the world's hold (gear-hold.ts). Run after
// `npx tsc -p .`: `node --test test/gear.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const law = new Function(`${['data', 'gear-law'].map(plain).join('\n')}\nreturn { GEARS, GEAR_FULL, REAL_RATE, YEAR_REAL_S, TAPE_SPEEDS, yearWords, gearTitle };`)();
const pace = new Function(`${plain('worker-pace')}\nreturn { restAfter, Pacer, TICK_MS };`)();
const hold = new Function(`${plain('gear-hold')}\nreturn { WorldHold, HOLD_MOST_S };`)();

test('a worker busy a share of the time rests the rest of it', () => {
  assert.equal(pace.restAfter(100, 1), 0);
  assert.equal(pace.restAfter(100, 0.5), 100);
  assert.equal(pace.restAfter(100, 0.25), 300);
  assert.ok(Math.abs(pace.restAfter(300, 0.75) - 100) < 1e-9);
  // Busy b and resting b(1 - s)/s is busy s of the time, at every share.
  for (const s of [0.25, 0.5, 0.75]) assert.ok(Math.abs(120 / (120 + pace.restAfter(120, s)) - s) < 1e-12);
});

test('the gears are real time and four shares, and a year at real time takes YEAR_REAL_S', () => {
  assert.deepEqual(law.GEARS.map(g => g.pacing.share), [null, 0.25, 0.5, 0.75, 1]);
  assert.equal(law.GEARS.length, law.GEAR_FULL + 1);
  assert.ok(Math.abs(12 / law.REAL_RATE - law.YEAR_REAL_S) < 1e-9);
  assert.ok(law.GEARS.every(g => g.pacing.rate === law.REAL_RATE), 'no gear is slower than real time');
  assert.equal(law.TAPE_SPEEDS.length, law.GEARS.length);
});

test('the button says the gear and how long a year takes at the pace measured', () => {
  assert.deepEqual(law.GEARS.map(g => g.name), ['real time', '25 %', '50 %', '75 %', 'full']);
  assert.equal(law.yearWords(0.1), 'about 120 s a year');
  assert.equal(law.yearWords(2), 'about 6 s a year');
  assert.equal(law.yearWords(24), 'about 2 years a second');
  assert.equal(law.yearWords(0), '');
  assert.equal(law.gearTitle(2, 2), 'Speed: 50 %, about 6 s a year');
  assert.equal(law.gearTitle(0, 0), 'Speed: real time');
});

test('at real time the worker steps the months it owes, one by one; at a share it steps one at least', () => {
  const real = new pace.Pacer();
  real.set(law.GEARS[0].pacing, 0); real.restart(0);
  real.begin(5000);
  assert.equal(real.more(0, 0), false, 'half a month owed: none');
  real.begin(10000);
  assert.equal(real.more(0, 0), true);
  assert.equal(real.more(1, 5), false, 'only one month was owed');
  assert.equal(real.after(1, 300, 4), 4, 'real time waits a short gap');
  const full = new pace.Pacer();
  full.set(law.GEARS[4].pacing, 0); full.restart(0);
  full.begin(1);
  assert.equal(full.more(0, 0), true);
  assert.equal(full.more(1, pace.TICK_MS + 1), false);
  assert.equal(full.more(1, 1), true, 'a share steps while the tick lasts');
  assert.equal(full.after(3, 200, 4), 0, 'full speed never rests');
});

test('a gear above real time rests, but never so long that a month owed at real time waits', () => {
  const q = new pace.Pacer();
  q.set(law.GEARS[1].pacing, 0); q.restart(0);
  q.begin(100);
  assert.equal(q.after(1, 400, 4), 1200, '25 %: busy 400 ms rests 1200');
  q.begin(100 + 12000); // a device so slow that real time owes more than the share steps
  assert.equal(q.after(0, 400, 4), 0, 'a month is owed at the real rate: no rest');
});

test('the world holds while any reason stands, and is let go once none does', () => {
  const h = new hold.WorldHold(), told = [];
  h.changed = on => told.push(on);
  assert.equal(h.has(), false);
  h.add('stroke', 0); h.add('course', 10); h.add('stroke', 20);
  assert.deepEqual(told, [true], 'told once');
  h.drop('stroke');
  assert.equal(h.has(), true);
  assert.equal(h.why(), 'course');
  h.drop('course'); h.drop('course');
  assert.deepEqual(told, [true, false]);
});

test('the guard lets go only of a stroke or a course older than HOLD_MOST_S, with no finger down', () => {
  const h = new hold.WorldHold(), most = hold.HOLD_MOST_S * 1000;
  h.add('stroke', 0);
  assert.equal(h.stale(most - 1, false), false);
  assert.equal(h.stale(most + 1, false), true);
  assert.equal(h.stale(10 * most, true), false, 'never with a finger down');
  h.restamp(most + 1);
  assert.equal(h.stale(most + 2, false), false, 'it does not fire again at once');
  const look = new hold.WorldHold();
  look.add('look', 0);
  assert.equal(look.stale(10 * most, false), false, 'the picture tool holds as long as it wants');
  look.add('course', 0); look.clear();
  assert.equal(look.has(), true, 'a new world ends the work and keeps the picture tool\'s hold');
  assert.equal(look.hasReason('course'), false);
});
