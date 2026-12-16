// The sRGB transfer the shaders work (shaders/lib/draw.wgsl `srgb`, `unsrgb`) keeps within a fifth of a step of the screen's 8 bits of the exact curve (IEC 61966-2-1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const wgsl = readFileSync(new URL('../shaders/lib/draw.wgsl', import.meta.url), 'utf8');
const numbers = name => wgsl.match(new RegExp(`const ${name} = [^(]*\\(([^)]*)\\)`))[1].split(',').map(Number);
const LIGHT = numbers('SRGB_LIGHT'), SHARE = numbers('SRGB_SHARE');
const TOE = 0.04045, TOE_LIGHT = 0.0031308;
const exactEncode = x => (x <= TOE_LIGHT ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
const encode = x => { if (x <= TOE_LIGHT) return 12.92 * x; const r = Math.sqrt(x), r4 = Math.sqrt(r), r8 = Math.sqrt(r4); return SHARE[0] * r + SHARE[1] * r4 + SHARE[2] * r8 + SHARE[3] * x; };
const decode = s => (s <= TOE ? s / 12.92 : LIGHT.reduceRight((a, c) => a * s + c, 0));
const STEP = 1 / 255, FIFTH = 0.2 * STEP;

test('the screen share of light is within a fifth of a step of the exact curve, for light from none to all', () => {
  for (let i = 0; i <= 100000; i++) assert.ok(Math.abs(encode(i / 100000) - exactEncode(i / 100000)) <= FIFTH, `light ${i / 100000}`);
});

test('the light of every level of the screen is within a fifth of a step of the exact curve, as the screen shows it', () => {
  for (let i = 0; i <= 255; i++) assert.ok(Math.abs(exactEncode(decode(i / 255)) - i / 255) <= FIFTH, `level ${i}`);
  for (let i = 0; i <= 100000; i++) assert.ok(Math.abs(exactEncode(decode(i / 100000)) - i / 100000) <= FIFTH, `share ${i / 100000}`);
});

test('the two curves are one another\'s inverse to within half a step', () => {
  for (let i = 0; i <= 255; i++) assert.ok(Math.abs(encode(decode(i / 255)) - i / 255) <= 0.5 * STEP, `level ${i}`);
});
