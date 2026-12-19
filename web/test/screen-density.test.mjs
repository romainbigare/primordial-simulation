import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';
const ScreenDensity = new Function('RENDER_FRAME_MS', `${plain('screen-density')}\nreturn ScreenDensity;`)(1000 / 60);

test('only sustained late screens lower density and timely screens restore it gradually', () => {
  const density = new ScreenDensity();
  for (let i = 0; i < 30; i++) { density.landed(200); density.landed(16); }
  assert.equal(density.dpr(2), 2);
  for (let i = 0; i < 4; i++) density.landed(48);
  assert.equal(density.dpr(2), 1.5);
  for (let i = 0; i < 15; i++) density.landed(70);
  assert.equal(density.dpr(2), 1.25);
  assert.equal(density.dpr(1), 1);
  for (let i = 0; i < 59; i++) density.landed(18);
  assert.equal(density.dpr(2), 1.25);
  density.landed(18);
  assert.equal(density.dpr(2), 1.5);
  density.reset();
  assert.equal(density.dpr(2), 2);
});
