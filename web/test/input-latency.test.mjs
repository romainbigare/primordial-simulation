import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

test('camera latency keeps the oldest input and records mean and peak on submission', () => {
  let now = 0;
  const { cameraInput, cameraSubmitted, spent, longest } = new Function('performance',
    `${plain('cost')}\n${plain('map-pointer')}\nreturn { cameraInput, cameraSubmitted, spent, longest };`)({ now: () => now });
  now = 10; cameraInput();
  now = 20; cameraInput();
  now = 40; cameraSubmitted();
  now = 50; cameraInput();
  now = 60; cameraSubmitted();
  now = 70; cameraSubmitted();
  now = 1000;
  assert.equal(spent('input camera ms'), 40);
  assert.equal(spent('input camera ms n'), 2);
  assert.equal(longest('input camera ms'), 30);
});
