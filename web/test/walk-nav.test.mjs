// The ground the animals walk on (web/src/walk/walk-nav.ts): what a river and a pond do to a body of a given size.
// Run after `npx tsc -p .`: `node --test test/walk-nav.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { navWorld as world, hare, deer } from './kit.mjs';

test('a river deeper than a body stands is a wall to the small and not to the tall', () => {
  // 5 m³/s: the thread is 0.86 m deep and the water 24 m wide.
  const nav = world(5);
  assert.ok(nav.depthAt(1000, 500) > 0.7);
  assert.equal(nav.wall(hare, 1000, 500), true);
  assert.equal(nav.wall(deer, 1000, 500), false);
  assert.ok(nav.speedShare(deer, 1000, 500) < 1);
  assert.equal(nav.wall(hare, 500, 500), false);
});

test('a channel narrower than a stride is stepped over', () => {
  const nav = world(0.001);
  assert.ok(nav.depthAt(1000, 500) > 0);
  assert.equal(nav.wall(deer, 1000, 500), false);
  assert.equal(nav.speedShare(deer, 1000, 500), 1);
});

test('a way never crosses a wall, and goes round where a wall ends', () => {
  const nav = world(5, 64), from = [900, 400], to = [1100, 400];
  const way = nav.path(hare, from, to, 200);
  assert.ok(way && way.length > 2, 'the hare goes round the end of the river');
  for (let a = 0; a < way.length - 1; a++) for (let s = 0; s <= 100; s++) {
    const f = s / 100;
    assert.equal(nav.wall(hare, way[a][0] + (way[a + 1][0] - way[a][0]) * f, way[a][1] + (way[a + 1][1] - way[a][1]) * f), false);
  }
  assert.deepEqual(nav.path(deer, from, to, 50), [from, to]);
  assert.equal(world(5).path(hare, from, to, 200), null, 'no way across a river that runs the square through');
});

test('a steep slope is a cost, and only a cliff is a wall', () => {
  const steady = world(0, 0, 0.6), cliff = world(0, 0, 1.4);
  assert.equal(steady.wall(deer, 1000, 1000), false);
  assert.ok(steady.speedShare(deer, 1000, 1000) < 0.5, 'a climb of 0.6 takes the deer under half its speed');
  assert.ok(steady.speedShare(deer, 1000, 1000) > steady.speedShare({ ...deer, kg: 400 }, 1000, 1000), 'and a heavier body more');
  assert.equal(cliff.wall(deer, 1000, 1000), true);
});
