// The binary16 reader and its scales (web/src/canopy.ts), from the compiled page code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../dist/.js/canopy.js', import.meta.url), 'utf8');
const reader = source.slice(source.indexOf('const HALF_NORMAL_SCALES')).replace(/^export /gm, '');
const unhalf = new Function(`${reader}\nreturn unhalf;`)();

test('every binary16 word reads exactly as its exponent and fraction specify', () => {
  for (let bits = 0; bits <= 0xffff; bits++) {
    const e = (bits >> 10) & 0x1f, m = bits & 0x3ff, sign = bits & 0x8000 ? -1 : 1;
    const expected = e === 0 ? sign * m * 2 ** -24 : e === 31 ? (m ? NaN : sign * Infinity) : sign * (1 + m / 1024) * 2 ** (e - 15);
    assert.ok(Object.is(unhalf(bits), expected), `binary16 word 0x${bits.toString(16)}`);
  }
});
