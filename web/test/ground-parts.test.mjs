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
const R = new Function('unhalf', 'keyOf', 'PLANE_A', 'PLANE_B', 'squaresOf', `${plain('ground-reads')}\nreturn { lieOf };`)(unhalf, keyOf, 4, 4, () => 1);
const N = { keyOf, ...new Function('keyOf', `${plain('ground-near')}\nreturn { channelNear };`)(keyOf) };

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

test('a tile holds the channel a texel names, how far its centre lies from that channel line, and whether a texel lies in a pond', () => {
  const side = 3, n = side * side, data = new Uint16Array((4 + 4 + 2) * n);
  const set = (t, k, v) => { data[4 * n + 4 * t + k] = half(v); };
  const far = (t, v) => { data[4 * t + 3] = half(v); };
  let lie = R.lieOf({ size: 1, gutter: 1 }, data);
  assert.deepEqual([lie.ponded, lie.code.every(c => c === 0), lie.line.every(l => l === Infinity)], [false, true, true]);
  // A texel that names no sample holds no line, whatever distance it stores.
  far(4, 7);
  assert.equal(R.lieOf({ size: 1, gutter: 1 }, data).line[4], Infinity);
  set(4, 0, 5); set(2, 0, 3); far(2, -12); set(6, 1, 1);
  lie = R.lieOf({ size: 1, gutter: 1 }, data);
  assert.deepEqual([lie.code[4], lie.code[2], lie.line[4], lie.line[2], lie.ponded], [5, 3, 7, 12, true]);
});

test('a window needs the channels where a texel that names one lies within the reach of its sample, and not past it', () => {
  // One tile of 4 x 4 texels of 10 m, no gutter, over a map of one square of 40 m; the samples are 10 m (depth 2, as the tile's): the texel (1, 1) names the sample that holds its centre (code 1 + step_most * (2 step_most + 2)) at 25 m of its line.
  const meta = { size: 4, gutter: 0, step_most: 1 }, map = { cell_m: 40, square_depth: 0 }, samples = { across: 4, down: 4, depth: 2 };
  const data = new Uint16Array((4 + 4 + 2) * 16);
  const at = 1 * 4 + 1;
  data[4 * 16 + 4 * at] = half(1 + 1 * 3 + 1); data[4 * at + 3] = half(25);
  const kept = new Map([[N.keyOf(2, 0, 0), { lie: R.lieOf(meta, data) }]]);
  const tiles = [{ depth: 2, x: 0, y: 0 }], reach = k => (k === 5 ? 30 : 1);
  // (Two texels of slack: 25 - 20 = 5 is within a reach of 30 of sample 5, the one that holds the texel's centre.)
  assert.equal(N.channelNear(kept, meta, map, tiles, [10, 10, 20, 20], samples, 30, reach), true);
  assert.equal(N.channelNear(kept, meta, map, tiles, [10, 10, 20, 20], samples, 30, () => 4), false);
  // A window two texels and more from that texel reads other texels: none names a channel.
  assert.equal(N.channelNear(kept, meta, map, tiles, [30, 30, 40, 40], samples, 30, reach), false);
  // A tile not kept may hold anything.
  assert.equal(N.channelNear(new Map(), meta, map, tiles, [30, 30, 40, 40], samples, 30, reach), true);
});
