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
const R = new Function('unhalf', 'keyOf', 'PLANE_A', 'PLANE_B', 'squaresOf', `${plain('ground-reads')}\nreturn { lieOf };`)(unhalf, () => 0, 4, 4, () => 1);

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

test('a tile holds how near a channel line its texels that name a sample lie, and a pond where a texel lies in one', () => {
  const side = 3, n = side * side, data = new Uint16Array((4 + 4 + 2) * n);
  const set = (t, k, v) => { data[4 * n + 4 * t + k] = half(v); };
  const far = (t, v) => { data[4 * t + 3] = half(v); };
  assert.deepEqual(R.lieOf({ size: 1, gutter: 1 }, data).holds, { line: Infinity, pond: false });
  // A texel that names no sample holds no line, whatever distance it stores.
  far(4, 7);
  assert.deepEqual(R.lieOf({ size: 1, gutter: 1 }, data).holds, { line: Infinity, pond: false });
  set(4, 0, 5); set(2, 0, 3); far(2, -12);
  assert.deepEqual(R.lieOf({ size: 1, gutter: 1 }, data).holds, { line: 7, pond: false });
  data.fill(0); set(2, 1, 1);
  assert.deepEqual(R.lieOf({ size: 1, gutter: 1 }, data).holds, { line: Infinity, pond: true });
});
