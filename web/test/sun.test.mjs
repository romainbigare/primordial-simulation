// The sun's height by month and the run of a shadow it sets (web/src/sun.ts). Run after `npx tsc -p .`: `node --test test/sun.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const code = ['data', 'sun'].map(plain).join('\n');
const { sunElevation, shadowRun } = new Function(`${code}\nreturn { sunElevation, shadowRun };`)();
const degrees = year => (sunElevation(year) * 180) / Math.PI;
const month = k => k / 12;

// The year runs from the north's midwinter, so month 0 is the first of January's month, month 5 June's.
test('the noon sun at a mid-high latitude stands low in January, middling in March and high in June', () => {
  assert.ok(Math.abs(degrees(month(0)) - 16) < 1, `January ${degrees(month(0))}`);
  assert.ok(Math.abs(degrees(month(2)) - 33) < 1, `March ${degrees(month(2))}`);
  assert.ok(Math.abs(degrees(month(5)) - 61) < 1, `June ${degrees(month(5))}`);
});

test('a shadow runs long in winter, short in summer, and a month is one sun', () => {
  assert.ok(Math.abs(shadowRun(month(0)) - 2.5) < 0.2);
  assert.ok(Math.abs(shadowRun(month(5)) - 0.39) < 0.05);
  assert.equal(shadowRun(7 + month(3)), shadowRun(42 + month(3) + 0.02));
});
