import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const WaterPace = new Function(`${plain('pace')}\nreturn WaterPace;`)();

test('water cadence follows the visible scale and the card pace', () => {
  const pace = new WaterPace();
  assert.equal(pace.fpsAt(10), 30);
  assert.equal(pace.fpsAt(100), 12);
  for (let i = 0; i < 3; i++) pace.time(50, i);
  assert.equal(pace.fpsAt(10), 12);
  assert.equal(pace.fpsAt(100), 12);
  for (let i = 0; i < 3; i++) pace.time(2, 15000 + i);
  assert.equal(pace.fpsAt(10), 30);
  assert.equal(pace.fpsAt(100), 12);
});
