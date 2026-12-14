// The swipe, the fan and the things in the air (web/src/swipe.ts, blow-flight.ts, airborne.ts). Run after `npx tsc -p .`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { swipeOf, throwOf, landingOf, flightOf, Airborne, THROW_LEAST_M, THROW_MOST_M } = new Function(`${['swipe', 'blow-flight', 'airborne'].map(plain).join('\n')}\nreturn { swipeOf, throwOf, landingOf, flightOf, Airborne, THROW_LEAST_M, THROW_MOST_M };`)();

test('a swipe is the way and speed of the last 150 ms, and a still hand is none', () => {
  const s = swipeOf([[0, 0, 0], [100, 0, 100], [200, 0, 200]], 200);
  assert.deepEqual(s.way, [1, 0]);
  assert.ok(Math.abs(s.speed - 1000) < 1e-9);
  assert.equal(swipeOf([[0, 0, 0], [0, 0, 100]], 100), null);
  assert.equal(swipeOf([[0, 0, 0], [50, 0, 100]], 500), null);
});

test('the throw grows with the speed on the ground between its least and its most', () => {
  assert.equal(throwOf(0), THROW_LEAST_M);
  assert.equal(throwOf(1e6), THROW_MOST_M);
  assert.ok(throwOf(1000) > THROW_LEAST_M && throwOf(1000) < THROW_MOST_M);
});

test('a thing lands inside the fan along the way, and flies its fall from the apex', () => {
  const [x, y] = landingOf([0, 0], [1, 0], 200, 0, 0.5);
  assert.ok(Math.abs(x - 110) < 1e-9 && Math.abs(y) < 1e-9);
  const f = flightOf([0, 0], [100, 0], 3, 1.5);
  assert.equal(f.t0, 3);
  assert.ok(f.seconds > 0 && f.apexM >= 2);
});

test('what is in the air lands in the order it left, each with its own time, and a flush lands the rest', () => {
  const air = new Airborne(), seen = [];
  air.launch('a', 2); air.launch('b', 1); air.launch('c', 5);
  air.tick(3, (item, t) => seen.push([item, t]));
  assert.deepEqual(seen, [['a', 2], ['b', 1]]);
  assert.ok(air.inAir());
  air.flush(4, (item, t) => seen.push([item, t]));
  assert.deepEqual(seen[2], ['c', 4]);
  assert.ok(!air.inAir());
});
