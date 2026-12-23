import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const between = { frames: 0 }, clock = { ms: 0 }, scene = { ms: () => clock.ms };
const { Fire } = new Function('between', 'scene', 'half', `${['layout', 'ground-types', 'plate-grid', 'lattices', 'change-reach', 'burns', 'fire-boxes', 'fire'].map(plain).join('\n')}\nreturn { Fire };`)(between, scene, x => (x > 0 ? 1 : 0));
const W = 40, H = 30, CELL = 2000, VIEW = [0, 0, W, H];
function planes(x, y) {
  const p = Object.fromEntries(['last', 'crown', 'age', 'flame', 'length', 'ash', 'gustEast', 'gustSouth', 'air', 'east', 'north', 'cured', 'wet'].map(k => [k, new Float32Array(W * H)]));
  if (x !== null) { p.flame[y * W + x] = 0.5; p.length[y * W + x] = 2; }
  return p;
}
/** The box that holds every box of `list` (null: none). */
const hull = list => list.reduce((a, b) => (a ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : b), null);
const ground = (f, share, view = VIEW) => hull(f.boxes(share, view, false, 16).ground);
function put(f, p) { f.put(W, H, CELL, p, 100, 0); }
function wideSmoke(p) { p.air[0] = p.air[W * H - 1] = 1; return p; }

test('local flame bounds follow texture frames and skip offscreen frames before merging', () => {
  between.frames = 0;
  const f = new Fire();
  put(f, planes(27, 16));
  assert.deepEqual(ground(f, 1), [26.5, 15.5, 28.5, 17.5]);
  between.frames++;
  put(f, wideSmoke(planes(14, 22)));
  assert.deepEqual(ground(f, 0.5), [13.5, 15.5, 28.5, 23.5]);
  assert.equal(ground(f, 0.5, [19, 18, 23, 21]), null);
  assert.deepEqual(ground(f, 0.5, [25, 14, 30, 19]), [26.5, 15.5, 28.5, 17.5]);
  assert.deepEqual(ground(f, 1), [13.5, 21.5, 15.5, 23.5]);
  put(f, wideSmoke(planes(4, 4)));
  assert.deepEqual(ground(f, 0.5), [3.5, 3.5, 28.5, 17.5]);
});

test('local bounds stay inside the map and clear on empty or reset planes', () => {
  between.frames = 0;
  const f = new Fire();
  put(f, planes(0, 0));
  assert.deepEqual(ground(f, 1), [0, 0, 1.5, 1.5]);
  between.frames++;
  put(f, planes(null, null));
  assert.equal(ground(f, 0.5), null);
  f.put(0, 0, 1, null, 0, 0);
  assert.equal(ground(f, 0.5), null);
});

test('previous flames are drawn while they fade and changed map shapes fall back', () => {
  between.frames = 0;
  const f = new Fire();
  put(f, planes(27, 16));
  between.frames++;
  put(f, planes(14, 22));
  assert.deepEqual(ground(f, 0.5), [13.5, 21.5, 15.5, 23.5]);
  between.frames++;
  f.put(H, W, CELL, planes(14, 22), 100, 0);
  assert.deepEqual(ground(f, 0.5), f.smokeReach);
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

test('a burning burn gives a box about what burns, near and far; a scar gives none and no smoke of its own', () => {
  const f = burnt();
  clock.ms = 5000;
  f.step();
  const [x0, y0, x1, y1] = ground(f, 1);
  // Its square is (20, 15) and it took at its middle: the box is about that place, not the square and its neighbours.
  assert.ok(x0 > 19 && y0 > 14 && x1 < 22 && y1 < 17 && x0 < 20.5 && x1 > 20.5, `burn within [${[x0, y0, x1, y1]}]`);
  assert.ok(f.boxes(1, VIEW, true, 16).smoke);
  assert.equal(ground(f, 1, [0, 0, 4, 4]), null, 'out of view');
  // Long after its front played out and its embers cooled, it is a scar.
  clock.ms = 1e7;
  f.step();
  assert.deepEqual(f.boxes(1, VIEW, false, 16), { ground: [], flames: [], smoke: null });
  assert.equal(f.boxes(1, VIEW, true, 16).smoke, null);
});

test('the box holds the hot ground while it glows and shrinks as burns end', () => {
  const f = burnt(3 * CELL);
  const [x0, y0, x1, y1] = ground(f, 1);
  assert.ok(x0 <= 17 && y0 <= 12 && x1 >= 24 && y1 >= 19, `hot ground within [${[x0, y0, x1, y1]}]`);
  // Its front done, the glow is the ground's alone: no flame and no smoke of its own stand there.
  clock.ms = 6e4;
  f.step();
  const glow = f.boxes(1, VIEW, false, 16);
  assert.ok(glow.ground.length);
  assert.deepEqual([glow.flames, glow.smoke], [[], null]);
  clock.ms = 1e7;
  f.step();
  assert.equal(ground(f, 1), null);
});

test('the rectangles the fire draws cover its boxes and none twice', () => {
  const { disjoint } = new Function(`${plain('layout')}\n${plain('soft-target')}\n${plain('flames')}\nreturn { disjoint };`)();
  const boxes = [[0, 0, 10, 10], [5, 5, 15, 15], [5, 0, 10, 20], [30, 2, 32, 4]];
  const out = disjoint(boxes), inside = (r, x, y) => x >= r[0] && x < r[2] && y >= r[1] && y < r[3];
  for (let x = 0; x < 40; x++) for (let y = 0; y < 25; y++) {
    assert.equal(out.filter(r => inside(r, x, y)).length, boxes.some(r => inside(r, x, y)) ? 1 : 0, `${x}, ${y}`);
  }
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
