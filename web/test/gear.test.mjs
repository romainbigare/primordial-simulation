// The gears (web/src/gear-law.ts), how the worker keeps them (worker-pace.ts) and the world's hold (gear-hold.ts). Run after
// `npx tsc -p .`: `node --test test/gear.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const law = new Function(`${['data', 'gear-law'].map(plain).join('\n')}\nreturn { GEARS, GEAR_FAST, REAL_RATE, YEAR_REAL_S, yearWords, gearTitle, tapeStep };`)();
const pace = new Function(`${plain('worker-pace')}\nreturn { Pacer };`)();
const hold = new Function(`${plain('gear-hold')}\nreturn { WorldHold, HOLD_MOST_S };`)();

test('the gears are real time and fast, and a year at real time takes YEAR_REAL_S', () => {
  assert.deepEqual(law.GEARS.map(g => g.name), ['real time', 'fast']);
  assert.deepEqual(law.GEARS.map(g => g.pacing.fast), [false, true]);
  assert.equal(law.GEAR_FAST, 1);
  assert.ok(Math.abs(12 / law.REAL_RATE - law.YEAR_REAL_S) < 1e-9);
  assert.ok(law.GEARS.every(g => g.pacing.rate === law.REAL_RATE), 'no gear is slower than real time');
});

test('the button says the gear and how long a year takes at the pace measured', () => {
  assert.equal(law.yearWords(law.REAL_RATE), 'about 240 s a year');
  assert.equal(law.yearWords(2), 'about 6 s a year');
  assert.equal(law.yearWords(24), 'about 2 years a second');
  assert.equal(law.yearWords(0), '');
  assert.equal(law.gearTitle(1, 2), 'Speed: fast, about 6 s a year');
  assert.equal(law.gearTitle(0, 0), 'Speed: real time');
});

test('at real time a month begins when the clock owes one, and the worker sleeps till then; fast, one begins as soon as the last ended', () => {
  const real = new pace.Pacer(), monthMs = 1000 / law.REAL_RATE;
  real.set(law.GEARS[0].pacing, 0); real.restart(0);
  assert.ok(Math.abs(real.dueIn(monthMs / 2) - monthMs / 2) < 1e-6, 'half a month owed: it sleeps the other half');
  assert.equal(real.dueIn(monthMs), 0);
  real.ended();
  assert.ok(Math.abs(real.dueIn(monthMs) - monthMs) < 1e-6, 'the month it owed ended: the next is a month away');
  real.restart(0);
  assert.equal(real.dueIn(100 * monthMs), 0);
  for (let i = 0; i < 100; i++) real.ended();
  assert.ok(real.dueIn(100 * monthMs) > 0, 'it owes no more than a few seconds of months');
  const fast = new pace.Pacer();
  fast.set(law.GEARS[1].pacing, 0); fast.restart(0);
  assert.equal(fast.dueIn(1), 0);
  fast.ended();
  assert.equal(fast.dueIn(1), 0, 'fast never rests');
});

test('a tape at real time runs the world\'s time at its real rate, whatever the spacing of its frames; fast, a frame a turn', () => {
  const years = [0, 1 / 12, 2 / 12, 1, 2, 3];
  const run = (frame, at, seconds, dt) => { let s = { frame, playYear: at }; for (let t = 0; t < seconds; t += dt) s = law.tapeStep(0, years, s.frame, s.playYear, dt); return s; };
  assert.equal(run(0, 0, law.YEAR_REAL_S / 12 * 1.01, 0.5).frame, 1, 'a month of real time: the frame a month on');
  assert.equal(run(0, 0, law.YEAR_REAL_S * 0.99, 0.5).frame, 2, 'just under a year: the last monthly frame');
  assert.equal(run(0, 0, law.YEAR_REAL_S * 1.01, 0.5).frame, 3, 'a year: the frame of the year');
  assert.equal(run(0, 0, 10 * law.YEAR_REAL_S, 1).frame, 5, 'it stops at the last frame');
  assert.deepEqual(law.tapeStep(law.GEAR_FAST, years, 2, 0, 0.016), { frame: 3, playYear: 1 });
  assert.equal(law.tapeStep(law.GEAR_FAST, years, 5, 0, 0.016).frame, 5, 'and not past the last');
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
