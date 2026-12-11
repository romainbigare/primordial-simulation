// The animal view (web/src/animal-view.ts): which look the animals have from the gear, the zoom and the real time. Run after
// `npx tsc -p .`: `node --test test/animal-view.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { AnimalView, VIEW_FADE_S, WAY_SQUARES_MOST, PATH_SQUARES_MOST, ZOOM_REST_S, aimOf, looksOf } = new Function(`${plain('animal-view')}\nreturn { AnimalView, VIEW_FADE_S, WAY_SQUARES_MOST, PATH_SQUARES_MOST, ZOOM_REST_S, aimOf, looksOf };`)();
const total = l => l.bodies + l.ways + l.paths;

test('the bodies show at real time, the long ways at the middle zoom of a faster gear, the paths close, and nothing far', () => {
  assert.deepEqual(aimOf(1, false), [1, 0, 0]);
  assert.deepEqual(aimOf(1e6, false), [1, 0, 0]);
  assert.deepEqual(aimOf(WAY_SQUARES_MOST * 2, true), [0, 0, 0]);
  assert.deepEqual(aimOf(WAY_SQUARES_MOST * 0.6, true), [0, 1, 0]);
  assert.deepEqual(aimOf(PATH_SQUARES_MOST * 0.5, true), [0, 0, 1]);
  // Between, the ways give way to the paths as these come in.
  const mid = aimOf(PATH_SQUARES_MOST * 0.8, true);
  assert.ok(mid[1] > 0 && mid[2] > 0 && mid[1] + mid[2] <= 1 + 1e-12);
});

test('the shares are never more than 1, at rest or on the way', () => {
  for (let sq = 1; sq < 1000; sq *= 1.07) for (const fast of [false, true]) {
    const a = aimOf(sq, fast);
    assert.ok(total(looksOf(a)) <= 1 + 1e-12);
    for (const b of [[1, 1, 1], [0.5, 0.5, 0.5], a.map(v => 1 - v)]) assert.ok(total(looksOf(b)) <= 1 + 1e-12);
  }
});

/** A view that goes fast at `t0` with `squares` in view, and is read every `dt` s. */
function run(steps) {
  const v = new AnimalView(), out = [];
  for (const [t, fast, squares] of steps) { v.watch(fast, squares, t); out.push([t, v.at(t)]); }
  return { v, out };
}

test('a look never jumps: the shares move by at most the fade rate, whatever the gear and the zoom do', () => {
  const dt = 0.01, v = new AnimalView();
  let before = null;
  for (let t = 0; t < 60; t += dt) {
    // The gear goes up and down, and the zoom sweeps from far to close and back.
    const fast = Math.floor(t / 7) % 2 === 1, squares = 400 * Math.exp(-6 * (1 - Math.cos(t / 4)) / 2);
    v.watch(fast, squares, t);
    const now = v.at(t);
    assert.ok(total(now) <= 1 + 1e-12);
    if (before) for (const k of ['bodies', 'ways', 'paths']) assert.ok(Math.abs(now[k] - before[k]) <= 1.5 * dt / VIEW_FADE_S + 1e-9, `${k} jumps at ${t}`);
    before = now;
  }
});

test('the same moment gives the same picture, however often and in what order it is asked', () => {
  const v = new AnimalView();
  v.watch(false, 50, 0);
  v.watch(true, 50, 10);
  v.watch(true, 5, 12);
  const a = v.at(10.3), b = v.at(11.7), c = v.at(10.3);
  assert.deepEqual(a, c);
  assert.deepEqual(v.at(11.7), b);
  assert.ok(a.bodies > 0 && a.bodies < 1);
});

test('going fast takes the bodies out over VIEW_FADE_S and slowing brings them back; a pause counts as slow', () => {
  const { v } = run([[0, false, 50], [10, true, 50]]);
  assert.equal(v.at(10).bodies, 1);
  assert.ok(Math.abs(v.at(10.5).bodies - 0.5) < 1e-12);
  assert.equal(v.at(10 + VIEW_FADE_S).bodies, 0);
  assert.ok(Math.abs(v.at(10 + VIEW_FADE_S).ways - 1) < 1e-12);
  v.watch(false, 50, 20);
  assert.equal(v.at(20 + VIEW_FADE_S).bodies, 1);
  assert.equal(v.fast, false);
});

test('the zoom is followed only after it rested', () => {
  const v = new AnimalView();
  v.watch(true, 90, 0);
  v.watch(true, 90, 5);
  assert.ok(v.at(8).ways > 0.9 && v.at(8).paths === 0);
  // A zoom in: nothing changes while it moves, and the paths begin only after it rested for ZOOM_REST_S.
  for (let t = 5; t < 6; t += 0.05) { v.watch(true, 90 * Math.exp(-4 * (t - 5)), t); assert.equal(v.at(t + 0.5).paths, 0); }
  const end = 90 * Math.exp(-4);
  let turned = false;
  for (let t = 6; t < 6 + ZOOM_REST_S - 0.1; t += 0.05) turned ||= v.watch(true, end, t);
  assert.equal(turned, false);
  assert.equal(v.watch(true, end, 6 + ZOOM_REST_S + 0.05), true);
  assert.ok(v.at(6 + ZOOM_REST_S + 0.05 + VIEW_FADE_S).paths > 0.99);
  assert.equal(v.moving(6 + ZOOM_REST_S + 0.05 + VIEW_FADE_S), false);
});
