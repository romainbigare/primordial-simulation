import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const WaterPace = new Function(`${plain('pace')}\nreturn WaterPace;`)();

test('water cadence follows the visible scale and the card pace', () => {
  const pace = new WaterPace();
  assert.equal(pace.fpsAt(0.05), 60);
  assert.equal(pace.fpsAt(1), 30);
  assert.equal(pace.fpsAt(100), 12);
  for (let i = 0; i < 3; i++) pace.time(50, i);
  assert.equal(pace.fpsAt(0.05), 30);
  assert.equal(pace.fpsAt(100), 12);
  for (let i = 0; i < 3; i++) pace.time(2, 15000 + i);
  assert.equal(pace.fpsAt(0.05), 60);
  assert.equal(pace.fpsAt(100), 12);
});
