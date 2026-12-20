import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';
const document = { createElement: () => ({ getContext: () => ({ fillStyle: '#123456' }) }), documentElement: {} };
const getComputedStyle = () => ({ getPropertyValue: () => '#123456' });
const { sceneSeed, earthUniforms } = new Function('document', 'getComputedStyle', 'matchMedia',
  `${plain('gpu')}\n${plain('seed')}\n${plain('field-window')}\nreturn { sceneSeed, earthUniforms };`)(document, getComputedStyle, () => ({ matches: false }));
const look = { mode: 'earth', layer: '', ramp: [], ground: 0 };
const uniforms = seed => new Float32Array(earthUniforms(look, [1, 2, 3, 4], [0, 0, 5, 6], [7, 8], 0, [], seed));

test('scene seeds preserve high words and fit exactly in the uniform', () => {
  for (const seed of [0, 1, 42, 2 ** 32 + 42, Number.MAX_SAFE_INTEGER]) {
    const value = sceneSeed(seed);
    assert.equal(value, sceneSeed(seed));
    assert.ok(Number.isInteger(value) && value >= 0 && value <= 0xffffff);
    assert.equal(uniforms(seed)[23], value);
  }
  assert.notEqual(sceneSeed(1), sceneSeed(2));
  assert.notEqual(sceneSeed(42), sceneSeed(2 ** 32 + 42));
  assert.equal(sceneSeed(Infinity), sceneSeed(0));
});

test('scene seed leaves the sea colour intact', () => {
  const a = uniforms(1), b = uniforms(2);
  assert.deepEqual([...a.slice(20, 23)], [...b.slice(20, 23)]);
  assert.deepEqual([...a.slice(20, 23)], [...new Float32Array([0x12 / 255, 0x34 / 255, 0x56 / 255])]);
});
