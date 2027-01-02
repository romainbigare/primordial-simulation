// The parts of the ground program (ground-parts.ts, web/shaders/land.wgsl `part`): the page names the parts the shaders name, what a tile holds is read from its texels as the shader reads them, and a plate
// is drawn with the made variant that leaves out the most parts it does not hold. Run after `npx tsc -p .`: `node --test test/ground-parts.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plain } from './kit.mjs';

const programs = {
  land: { of: 'land', without: [] },
  land_dry: { of: 'land', without: ['rivers', 'liquid'] },
  land_wet: { of: 'land', without: ['liquid'] },
  plates: { of: 'plates', without: [] },
};
const P = new Function('programs', `${plain('ground-parts')}\nreturn { groundProgram, groundVariants, GROUND };`)(() => programs);
const half = x => { const f = new Float32Array([x]), i = new Uint32Array(f.buffer)[0]; const s = (i >> 16) & 0x8000, e = ((i >> 23) & 0xff) - 112; return e <= 0 ? s : s | (e << 10) | ((i >> 13) & 0x3ff); };
const unhalf = h => { const e = (h >> 10) & 31, m = h & 1023, v = e === 0 ? m * 2 ** -24 : (1 + m / 1024) * 2 ** (e - 15); return h & 0x8000 ? -v : v; };
const keyOf = (d, x, y) => d * 1e6 + x * 1e3 + y;
const N = new Function('unhalf', 'keyOf', 'CHANNEL_BLOCK', 'CHANNEL_SLOTS', 'PLANE_A', 'PLANE_B', 'PLANE_C', `${plain('ground-near')}\nreturn { channelBlocks, channelNear };`)(unhalf, keyOf, 8, 4, 4, 4, 2);
const R = new Function('unhalf', 'keyOf', 'PLANE_A', 'PLANE_B', 'squaresOf', 'channelBlocks', `${plain('ground-reads')}\nreturn { lieOf, GroundReader };`)(unhalf, keyOf, 4, 4, () => 1, N.channelBlocks);

const ready = (...names) => ({ ready: n => names.includes(n) });

test('the page names the parts the ground program names', () => {
  const wgsl = readFileSync(new URL('../shaders/land.wgsl', import.meta.url), 'utf8');
  const named = [...wgsl.matchAll(/^\/\/ part (\w+):/gm)].map(m => m[1]).sort();
  const ts = readFileSync(new URL('../src/ground-parts.ts', import.meta.url), 'utf8');
  assert.deepEqual([...ts.match(/export const PARTS = \[([^\]]*)\]/)[1].matchAll(/'(\w+)'/g)].map(m => m[1]).sort(), named);
});

test('a plate takes the made variant that leaves out the most parts it does not hold', () => {
  const all = ready('land', 'land_dry', 'land_wet');
  assert.deepEqual(P.groundVariants().sort(), ['land_dry', 'land_wet']);
  assert.equal(P.groundProgram(all, []), 'land_dry');
  assert.equal(P.groundProgram(all, ['rivers']), 'land_wet');
  assert.equal(P.groundProgram(all, ['liquid']), 'land');
  assert.equal(P.groundProgram(all, ['liquid', 'rivers']), 'land');
  // A variant not made yet is not taken: the whole program is the choice that is always made.
  assert.equal(P.groundProgram(ready('land'), []), 'land');
  assert.equal(P.groundProgram(ready('land', 'land_wet'), []), 'land_wet');
  assert.equal(P.groundProgram(ready('land', 'land_wet'), ['liquid']), 'land');
});

// One tile of 4 x 4 texels of 10 m, no gutter, in one block, over a map of one square of 40 m; the samples are 10 m (depth 2, as the tile's): `name` makes texel (i, j) name the sample that holds its centre (stepped by (dx, dy)) at `d` m of its line.
const meta = { size: 4, gutter: 0, step_most: 1 }, map = { cell_m: 40, square_depth: 0 }, samples = { across: 4, down: 4, depth: 2 };
const tile = () => new Uint16Array((4 + 4 + 2) * 16);
const name = (data, i, j, d, dx = 0, dy = 0) => { const t = 4 * j + i; data[4 * 16 + 4 * t] = half(1 + (dx + 1) + 3 * (dy + 1)); data[4 * t + 3] = half(d); };
const kept = data => new Map([[keyOf(2, 0, 0), { lie: R.lieOf(meta, data, map, samples, 2, 0, 0) }]]);

test('a tile holds whether a texel lies in a pond', () => {
  const data = tile();
  assert.equal(R.lieOf(meta, data, map, samples, 2, 0, 0).ponded, false);
  data[4 * 16 + 4 * 2 + 1] = half(1);
  assert.equal(R.lieOf(meta, data, map, samples, 2, 0, 0).ponded, true);
});

test('a block keeps each sample its texels name with their least distance less two texels, and a block that names too many is always held', () => {
  const data = tile();
  name(data, 1, 1, 25); name(data, 2, 1, -23, -1, 0); name(data, 0, 3, 40, 1, 0);
  const lie = R.lieOf(meta, data, map, samples, 2, 0, 0);
  // Sample (1, 1) = 5 is named twice (25 and 23 m off, the least less 20 m: 3); sample (1, 3) = 13 once (40 - 20).
  assert.deepEqual([...lie.sample.slice(0, 3)], [5, 13, -1]);
  assert.deepEqual([...lie.near.slice(0, 2)], [3, 20]);
  const many = tile();
  for (const [i, j] of [[0, 0], [1, 0], [2, 0], [3, 0], [0, 1]]) name(many, i, j, 90);
  assert.equal(R.lieOf(meta, many, map, samples, 2, 0, 0).sample[0] <= -1, true);
});

test('a window needs the channels where a block it touches names a sample within reach of its line, and not past it', () => {
  const data = tile();
  name(data, 1, 1, 25);
  const tiles = [{ depth: 2, x: 0, y: 0 }], reach = k => (k === 5 ? 30 : 1);
  assert.equal(N.channelNear(kept(data), meta, map, tiles, [10, 10, 20, 20], 30, reach), true);
  assert.equal(N.channelNear(kept(data), meta, map, tiles, [10, 10, 20, 20], 30, () => 2), false);
  // A reach past the most is none.
  assert.equal(N.channelNear(kept(data), meta, map, tiles, [10, 10, 20, 20], 2, reach), false);
  // A tile with no channel needs none; a tile not kept may hold anything.
  assert.equal(N.channelNear(kept(tile()), meta, map, tiles, [0, 0, 40, 40], 1e9, () => 1e9), false);
  assert.equal(N.channelNear(new Map(), meta, map, tiles, [30, 30, 40, 40], 30, reach), true);
});

test('the plate keeps the second channel when the first is dry', () => {
  const data = tile();
  name(data, 1, 1, 30);
  const second = 8 * 16 + 2 * 5;
  data[second] = half(6); // One sample east of (1, 1).
  data[second + 1] = half(-24);
  const tiles = [{ depth: 2, x: 0, y: 0 }];
  const sees = reach => N.channelNear(kept(data), meta, map, tiles, [10, 10, 20, 20], 30, k => k === 6 ? reach : 0);
  assert.equal(sees(4), true);
  assert.equal(sees(3), false);
});

test('the channel lip follows discharge without changing tile elevations', () => {
  const data = tile();
  name(data, 1, 1, -2);
  name(data, 2, 1, -4);
  const tiles = kept(data);
  Object.assign(tiles.get(keyOf(2, 0, 0)), { depth: 2, x: 0, y: 0 });
  const ground = new R.GroundReader(meta, map, tiles);
  const initial = ground.groundAt(20, 15);
  assert.equal(ground.groundAt(20, 15, () => 2).inland, 1);
  assert.equal(ground.groundAt(20, 15, () => 4).inland, -1);
  assert.equal(ground.groundAt(20, 15, () => 0).inland, undefined);
  assert.deepEqual(ground.groundAt(20, 15), initial);
});
