// The ground the animals walk on (web/src/walk/walk-nav.ts): what a river and a pond do to a body of a given size.
// Run after `npx tsc -p .`: `node --test test/walk-nav.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { navWorld as world, hare, deer } from './kit.mjs';

test('a river deeper than a body stands is a wall to the small and not to the tall', () => {
  // 5 m³/s: the thread is 0.86 m deep and the water 24 m wide.
  const nav = world(5);
  assert.ok(nav.texelDepth(1000, 500) > 0.7);
  assert.equal(nav.wall(hare, 1000, 500), true);
  assert.equal(nav.wall(deer, 1000, 500), false);
  assert.ok(nav.speedShare(deer, 1000, 500) < 1);
  assert.equal(nav.wall(hare, 500, 500), false);
});

test('a channel narrower than a stride is stepped over', () => {
  const nav = world(0.001);
  assert.ok(nav.texelDepth(1000, 500) > 0);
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

test('the ways the search finds are those it found before it shared its core with the spread: a hash of six ways over a ridge with a pass', () => {
  const height = (x, y) => (Math.abs(x - 1000) < 20 && !(y > 1400 && y < 1600) ? 400 : 20 * Math.sin(x / 150) * Math.cos(y / 220));
  const nav = world(5, 128, 0, { height, under: (x, y) => 0.4 + 0.3 * Math.sin(x / 90 + y / 70) });
  const ways = [[deer, [300, 300], [1700, 700]], [deer, [400, 1000], [1600, 1900]], [hare, [200, 1800], [1800, 200]], [hare, [900, 900], [1100, 1000]], [deer, [1500, 300], [500, 1700]], [deer, [100, 100], [1900, 1900]]].map(([b, from, to]) => nav.path(b, from, to, 200));
  assert.equal(createHash('sha1').update(JSON.stringify(ways)).digest('hex'), '4dc36656edbd808500c020af604bdcc4336c8981');
});

test('the texel answers for the way, the point for the body: a narrow river fills its texels and only half its width about its line', () => {
  // 0.01 m³/s: a river under 4 m wide in texels of 7.8 m, its line at x = 1001 m.
  const nav = world(0.01, undefined, 0, { line: 1001 }), width = nav.observeAt(1001, 500).width;
  assert.ok(width < nav.texelM / 2, `${width} m`);
  const beside = 1001 + width;
  assert.ok(nav.texelDepth(beside, 500) > 0, 'a way through the texel meets the river');
  assert.equal(nav.pointDepth(beside, 500), 0, 'and a body a width off its line stands dry');
  assert.ok(nav.pointDepth(1001 + width / 4, 500) > 0 && nav.pointDepth(1001 - width / 4, 500) > 0, 'on either side of the line');
});

test('where a small channel joins, a texel names it, and a point in that texel still finds the wider river about it', () => {
  // The line at x = 1001 m; the texel that holds the point names a stream of another sample, whose line lies a little off.
  const nav = world(0.01, undefined, 0, { line: 1001 }), w = nav.ground.world, lie = w.tile(), flow = w.flowAt;
  w.flowAt = k => (k % w.across === 10 ? 1e-6 : flow(k));
  const o = Math.floor(500 / w.texelM) * w.tileSide + Math.floor(1002 / w.texelM);
  lie.code[o] += 2;
  lie.sd[o] = -2;
  assert.ok(nav.pointDepth(1002, 500) > 0);
});
