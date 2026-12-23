import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const between = { frames: 0 }, clock = { ms: 0 }, scene = { ms: () => clock.ms };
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
  assert.deepEqual(f.boxes(1, VIEW, false).ground, [26, 15, 29, 18]);
  between.frames++;
  put(f, wideSmoke(planes(14, 22)));
  assert.deepEqual(f.boxes(0.5, VIEW, false).ground, [13, 15, 29, 24]);
  assert.equal(f.boxes(0.5, [19, 18, 23, 21], false).ground, null);
  assert.deepEqual(f.boxes(0.5, [25, 14, 30, 19], false).ground, [26, 15, 29, 18]);
  assert.deepEqual(f.boxes(1, VIEW, false).ground, [13, 21, 16, 24]);
  put(f, wideSmoke(planes(4, 4)));
  assert.deepEqual(f.boxes(0.5, VIEW, false).ground, [3, 3, 29, 18]);
});

test('local bounds stay inside the existing draw and clear on empty or reset planes', () => {
  between.frames = 0;
  const f = new Fire();
  put(f, planes(0, 0));
  assert.deepEqual(f.boxes(1, VIEW, false).ground, [0, 0, 2, 2]);
  between.frames++;
  put(f, planes(null, null));
  assert.equal(f.boxes(0.5, VIEW, false).ground, null);
  f.put(0, 0, 1, null, 0, 0);
  assert.equal(f.boxes(0.5, VIEW, false).ground, null);
});

test('previous flames are clipped to the existing draw and changed map shapes fall back', () => {
  between.frames = 0;
  const f = new Fire();
  put(f, planes(27, 16));
  between.frames++;
  put(f, planes(14, 22));
  assert.deepEqual(f.boxes(0.5, VIEW, false).ground, [13, 21, 16, 24]);
  between.frames++;
  f.put(H, W, CELL, planes(14, 22), 100, 0);
  assert.deepEqual(f.boxes(0.5, VIEW, false).ground, f.smokeReach);
});

/** A map with one burn of god mode on square (20, 15), played at time 0: with no flames of the core's there, and the
 * squares of the box about it. */
function burnt(hot = 0) {
  between.frames = 0;
  clock.ms = 0;
  const f = new Fire(), p = planes(null, null);
  p.last[15 * W + 20] = 0.5;
  put(f, p);
  const reached = new Uint8Array(W * H); reached[15 * W + 20] = 1;
  f.play(reached, [20.5, 15.5], [], hot);
  return f;
}

test('a burning burn gives the box of its squares, near and far; a scar gives none and no smoke of its own', () => {
  const f = burnt();
  assert.deepEqual(f.boxes(1, VIEW, false).ground, [19, 14, 22, 17]);
  assert.deepEqual(f.boxes(1, VIEW, true).smoke, [19, 14, 22, 17]);
  assert.equal(f.boxes(1, [0, 0, 4, 4], false).ground, null, 'out of view');
  // Long after its front played out and its embers cooled, it is a scar.
  clock.ms = 1e7;
  f.step();
  assert.deepEqual(f.boxes(1, VIEW, false), { ground: null, flames: null, smoke: null });
  assert.equal(f.boxes(1, VIEW, true).smoke, null);
});

test('the box holds the hot ground while it glows and shrinks as burns end', () => {
  const f = burnt(3 * CELL);
  const [x0, y0, x1, y1] = f.boxes(1, VIEW, false).ground;
  assert.ok(x0 <= 17 && y0 <= 12 && x1 >= 24 && y1 >= 19, `hot ground within [${[x0, y0, x1, y1]}]`);
  // Its front done, the glow is the ground's alone: no flame and no smoke of its own stand there.
  clock.ms = 6e4;
  f.step();
  const glow = f.boxes(1, VIEW, false);
  assert.ok(glow.ground);
  assert.deepEqual([glow.flames, glow.smoke], [null, null]);
  clock.ms = 1e7;
  f.step();
  assert.equal(f.boxes(1, VIEW, false).ground, null);
});

test('the flames layer asks no frames where only scars lie', async () => {
  const f = burnt();
  clock.ms = 1e7;
  f.step();
  const { Flames } = new Function('between', 'notMade', 'spend', `${plain('layout')}\n${plain('soft-target')}\n${plain('flames')}\nreturn { Flames };`)({ ground: () => 0 }, () => [], () => {});
  f.prepare = () => {};
  const layer = new Flames(f);
  layer.land = { lawBinds: () => ({}) };
  const frame = { ox: 0, oy: 0, w: 800, h: 600, s: 20, d: 1, waiting: [], budget: { embers: 1 }, map: { cellM: CELL, w: W, h: H }, moment: { share: 1, fireMs: 0 } };
  assert.deepEqual(layer.frame(frame), { moves: false, nextMs: Infinity, trees: false });
});
