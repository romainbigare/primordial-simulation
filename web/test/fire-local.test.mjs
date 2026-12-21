import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const between = { frames: 0 }, scene = { ms: () => 0 };
const { Fire } = new Function('between', 'scene', 'half', `${['layout', 'ground-types', 'plate-grid', 'burns', 'fire'].map(plain).join('\n')}\nreturn { Fire };`)(between, scene, x => x);
const W = 40, H = 30, CELL = 2000, VIEW = [0, 0, W, H];
function planes(x, y) {
  const p = Object.fromEntries(['last', 'crown', 'age', 'flame', 'length', 'ash', 'gustEast', 'gustSouth', 'air', 'east', 'north', 'cured', 'wet'].map(k => [k, new Float32Array(W * H)]));
  if (x !== null) { p.flame[y * W + x] = 0.5; p.length[y * W + x] = 2; }
  return p;
}
function put(f, p) { f.put(W, H, CELL, p, 100, 0); }
function wideSmoke(p) { p.air[0] = p.air[W * H - 1] = 1; return p; }

test('local flame bounds follow texture frames and skip offscreen frames before merging', () => {
  between.frames = 0;
  const f = new Fire();
  put(f, planes(27, 16));
  assert.deepEqual(f.localFlames(1, VIEW), [26, 15, 29, 18]);
  between.frames++;
  put(f, wideSmoke(planes(14, 22)));
  assert.deepEqual(f.localFlames(0.5, VIEW), [13, 15, 29, 24]);
  assert.equal(f.localFlames(0.5, [19, 18, 23, 21]), null);
  assert.deepEqual(f.localFlames(0.5, [25, 14, 30, 19]), [26, 15, 29, 18]);
  assert.deepEqual(f.localFlames(1, VIEW), [13, 21, 16, 24]);
  put(f, wideSmoke(planes(4, 4)));
  assert.deepEqual(f.localFlames(0.5, VIEW), [3, 3, 29, 18]);
});

test('local bounds stay inside the existing draw and clear on empty or reset planes', () => {
  between.frames = 0;
  const f = new Fire();
  put(f, planes(0, 0));
  assert.deepEqual(f.localFlames(1, VIEW), [0, 0, 2, 2]);
  between.frames++;
  put(f, planes(null, null));
  assert.equal(f.localFlames(0.5, VIEW), null);
  f.put(0, 0, 1, null, 0, 0);
  assert.equal(f.localFlames(0.5, VIEW), null);
});

test('previous flames are clipped to the existing draw and changed map shapes fall back', () => {
  between.frames = 0;
  const f = new Fire();
  put(f, planes(27, 16));
  between.frames++;
  put(f, planes(14, 22));
  assert.deepEqual(f.localFlames(0.5, VIEW), [13, 21, 16, 24]);
  between.frames++;
  f.put(H, W, CELL, planes(14, 22), 100, 0);
  assert.deepEqual(f.localFlames(0.5, VIEW), f.flames);
});

test('retained god burns use the full draw for flames, hot ground and veil', () => {
  between.frames = 0;
  const f = new Fire(), p = planes(20, 15);
  p.last[15 * W + 20] = 0.5;
  put(f, p);
  const reached = new Uint8Array(W * H); reached[15 * W + 20] = 1;
  f.play(reached, [20.5, 15.5], [], CELL);
  assert.deepEqual(f.localFlames(1, VIEW), f.flames);
  f.undone();
  assert.deepEqual(f.localFlames(1, VIEW), f.flames);
});
