// The finger's way, the fan and the things in the air (web/src/finger.ts, blow-flight.ts, airborne.ts). Run after `npx tsc -p .`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { Finger, offPath, throwOf, landingOf, flightOf, Airborne, THROW_LEAST_M, THROW_MOST_M } = new Function(`${['path', 'finger', 'blow-flight', 'airborne'].map(plain).join('\n')}\nreturn { Finger, offPath, throwOf, landingOf, flightOf, Airborne, THROW_LEAST_M, THROW_MOST_M };`)();

/** The legs of a finger that goes through `points` ([x, y, ms]), a frame of the page after each `every` points, then lifts. */
function legsOf(points, every = 1, mPerPx = 0.1) {
  const [x, y, ms] = points[0], finger = new Finger([x, y], ms), legs = [];
  points.slice(1).forEach(([x, y, ms], i) => { legs.push(finger.move([x, y], ms, mPerPx)); if ((i + 1) % every === 0) legs.push(finger.frame()); });
  return { before: legs.filter(l => l), all: [...legs, finger.lift()].filter(l => l) };
}

test('the legs follow the whole way of the finger, bends and all, and none waits for its lift', () => {
  const circle = Array.from({ length: 121 }, (_, i) => [30 * Math.cos(i * Math.PI / 60), 30 * Math.sin(i * Math.PI / 60), 8 * i]);
  for (const every of [1, 2, 30, 1000]) {
    const { before, all } = legsOf(circle, every), path = [all[0].from, ...all.map(l => l.to)];
    for (const [x, y] of circle) assert.ok(offPath(path, [x, y]) <= 0.25, 'no point of the finger lies off the path');
    all.forEach((l, i) => i && assert.deepEqual(l.from, all[i - 1].to, 'each leg goes on from the last'));
    assert.deepEqual([path[0], path.at(-1)], [circle[0].slice(0, 2), circle.at(-1).slice(0, 2)], 'from where it came down to where it lifts');
    assert.ok(before.length >= all.length - 1, 'only the last leg is made at the lift');
  }
});

test('a leg has the way and the speed of the finger, and a finger that never moved has none', () => {
  const { all } = legsOf([[0, 0, 0], [10, 0, 50], [20, 0, 100], [30, 0, 150]]);
  for (const l of all) { assert.deepEqual(l.way, [1, 0]); assert.ok(Math.abs(l.speed - 200) < 1e-9); }
  assert.deepEqual(legsOf([[5, 5, 0], [5, 5, 400]]).all, []);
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

test('what is in the air lands in the order it left, each with its own time', () => {
  const air = new Airborne(), seen = [];
  air.launch('a', 2); air.launch('b', 1); air.launch('c', 5);
  air.tick(3, (item, t) => seen.push([item, t]));
  assert.deepEqual(seen, [['a', 2], ['b', 1]]);
  assert.ok(air.inAir());
  air.clear();
  assert.ok(!air.inAir());
});
