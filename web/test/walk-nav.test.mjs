// The ground the animals walk on (web/src/walk-nav.ts): what a river and a pond do to a body of a given size.
// Run after `npx tsc -p .`: `node --test test/walk-nav.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const code = ['land', 'walk-nav'].map(plain).join('\n');
const { WalkNav } = new Function('NAV_DEPTH_STEPS', 'unhalf', 'half', `${code}\nreturn { WalkNav };`)(8, x => x, x => x);

const SIDE = 256, CELL = 2000, TEXEL = CELL / SIDE, SAMPLE = 125, ACROSS = CELL / SAMPLE, STEP_MOST = 21;
const LAWS = { channel_width: 7.2, channel_width_exp: 0.5, channel_depth: 0.3, channel_depth_exp: 0.4, flood: 5, station: 0.26 };
/** One square of level ground with a river along x = 1000 m from the top to row `until` of texels, carrying `q` m³/s. */
function world(q, until = SIDE, rise = 0) {
  const n = SIDE * SIDE, lie = { x: 0, y: 0, texel: TEXEL, h: new Float32Array(n), sd: new Float32Array(n).fill(6e4), code: new Uint16Array(n), pond: new Int16Array(n).fill(-1) };
  const own = t => Math.floor((t + 0.5) * (TEXEL / SAMPLE));
  for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) lie.h[j * SIDE + i] = rise * (i + 0.5) * TEXEL;
  for (let j = 0; j < until; j++) for (let i = 0; i < SIDE; i++) {
    const o = j * SIDE + i;
    lie.sd[o] = (i + 0.5) * TEXEL - 1000;
    lie.code[o] = 1 + (8 - own(i) + STEP_MOST) + (2 * STEP_MOST + 1) * STEP_MOST;
  }
  return new WalkNav({
    squares: [1, 1], cellM: CELL, texelM: TEXEL, across: ACROSS, sampleM: SAMPLE, stepMost: STEP_MOST, tileSide: SIDE, laws: LAWS,
    tile: () => lie, pondLevels: () => new Float32Array(0), flowAt: k => (k % ACROSS === 8 ? q : 0), floodAt: () => 0, canopy: () => 0, undergrowth: () => 0, stamp: () => 0,
  });
}
// A hare's size and a deer's (standing height 0.6 of the length).
const body = (kg, lengthM) => ({ kg, lengthM, standM: 0.6 * lengthM, perMJ: 3 * kg, walkMs: 1, restW: 70 * (kg / 60) ** 0.75 });
const hare = body(3, 0.4), deer = body(60, 1.5);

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
