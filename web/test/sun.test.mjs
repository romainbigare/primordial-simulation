// The run of a shadow by the sun's height (web/src/sun.ts). Run after `npx tsc -p .`: `node --test test/sun.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { shadowRun } = new Function(`${plain('sun')}\nreturn { shadowRun };`)();
const degrees = d => (d * Math.PI) / 180;

test('a shadow runs as the cotangent of the sun, half over each axis', () => {
  assert.ok(Math.abs(shadowRun(degrees(15)) - 2.64) < 0.01);
  assert.ok(Math.abs(shadowRun(degrees(45)) - Math.SQRT1_2) < 1e-9);
  assert.ok(Math.abs(shadowRun(degrees(61)) - 0.39) < 0.01);
});

test('the higher the sun, the shorter the shadow', () => {
  assert.ok(shadowRun(degrees(60)) < shadowRun(degrees(30)) && shadowRun(degrees(30)) < shadowRun(degrees(15)));
});
