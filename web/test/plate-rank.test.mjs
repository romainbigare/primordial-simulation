// The one rank of a plate and where the camera is going (web/src/plate-rank.ts, camera-motion.ts). Run after `npx tsc -p .`: `node --test test/plate-rank.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P, screenOf, worldOf } from './plate-kit.mjs';

const g = worldOf(32), [d0] = g.meta.depths, S = 400;
const key = p => P.keyOf(p.depth, p.x, p.y);
const rest = screenOf(10, 10, S), fine = P.levelsAt(g, S * 2).fine;
/** The screen of `rest` with the camera going to `then`. */
const going = (then, sc = rest) => ({ ...sc, then });
/** The camera of `rest` moved by (`dx`, `dy`) squares and scaled by `k`, about the screen's middle. */
const moved = (dx, dy, k = 1) => {
  const cam = rest.cam, s = cam.s * k, cx = (rest.w / 2 - cam.ox) / cam.s + dx, cy = (rest.h / 2 - cam.oy) / cam.s + dy;
  return { s, ox: rest.w / 2 - cx * s, oy: rest.h / 2 - cy * s };
};
const view = P.cellsInView(g, rest, fine);
/** The keys of the plates from the first depth down to the plate `at` (a source has none missing above it). */
const down = at => { const keys = new Set(); for (let d = d0; d <= at.depth; d++) keys.add(key(P.ancestorAt(at, d))); return keys; };

test('the order of keys: the more levels lacking first, then the coarser depth, then the nearer', () => {
  const k = (lack, depth, near) => ({ lack, depth, near }), sorted = [k(3, 5, 0.9), k(3, 6, 0.1), k(2, 1, 0), k(2, 1, 0.5), k(0, 0, 0)];
  for (let i = 1; i < sorted.length; i++) assert.ok(P.compareKeys(sorted[i - 1], sorted[i]) < 0);
});

test('the number of a key orders as the key does, over every key the grid holds, the nearest and the farthest of each depth', () => {
  const depths = g.top - d0 + 1, near = [0, 0.5, 1 - 2 ** -30], keys = [];
  for (let lack = 0; lack <= depths; lack++) for (let depth = 0; depth < depths; depth++) for (const n of near) keys.push({ lack, depth, near: n });
  const byKey = [...keys].sort(P.compareKeys), byNumber = [...keys].sort((a, b) => P.rankNumber(g, a) - P.rankNumber(g, b));
  assert.deepEqual(byNumber, byKey);
  assert.equal(P.rankNumber(g, null), Infinity);
});

test('a rank has the levels the screen lacks at the place of a plate, counted from the deepest plate held above it with every plate above it held too', () => {
  const cell = view[0], held = down(P.ancestorAt(cell, fine - 3)), keyOf = P.rankKeyOf(g, rest, p => held.has(key(p)));
  assert.equal(keyOf(cell).lack, 3);
  assert.equal(keyOf(P.parentOf(cell)).lack, 3);
  down(P.parentOf(cell)).forEach(k => held.add(k));
  assert.equal(keyOf(cell).lack, 1, 'its parent is held now');
  assert.equal(keyOf(P.ancestorAt(cell, fine - 3)).lack, 4, 'a plate on the way down is as urgent as the places below it');
});

test('level by level: with the screen lacking the same everywhere, every plate of a depth comes before any plate of the next', () => {
  const held = new Set(P.cellsInView(g, rest, d0).map(key)), keyOf = P.rankKeyOf(g, rest, p => held.has(key(p)));
  const want = P.wantedPlates(g, rest).filter(p => !held.has(key(p))).map(p => ({ p, k: keyOf(p) })).filter(w => w.k.lack > 0).sort((a, b) => P.compareKeys(a.k, b.k));
  const depths = want.map(w => w.p.depth);
  assert.deepEqual(depths, [...depths].sort((a, b) => a - b));
  assert.deepEqual([...new Set(depths)], Array.from({ length: fine - d0 }, (_, i) => d0 + 1 + i));
});

test('the softest place first: a plate whose place lacks more levels ranks before one that lacks fewer, wherever they lie', () => {
  const [a, b] = [view[0], view[view.length - 1]], held = new Set([...down(P.ancestorAt(a, fine - 1)), ...down(P.ancestorAt(b, fine - 4))]);
  const keyOf = P.rankKeyOf(g, rest, p => held.has(key(p)));
  assert.ok(P.compareKeys(keyOf(b), keyOf(a)) < 0);
});

test('a plate not wanted has no rank: finer than the depth shown, or beyond the places swept, or past the skirt of its depth', () => {
  const rank = P.rankOf(g, rest, () => true), cell = view[0];
  assert.ok(Number.isFinite(rank(cell)) && Number.isFinite(rank(P.parentOf(cell))));
  assert.equal(rank(P.cellsInView(g, rest, fine + 1)[0]), Infinity);
  assert.equal(rank({ depth: fine, x: cell.x + 40, y: cell.y }), Infinity, 'no ring at rest');
});

test('the prediction ahead of a pan: a plate where the camera is going ranks before one behind it, and is wanted where there was no ring', () => {
  const then = moved(2, 0), sc = going(then), keyOf = P.rankKeyOf(g, sc, () => false), cell = view[0];
  const side = P.squaresOfPlate(g, cell)[2] - P.squaresOfPlate(g, cell)[0];
  const ahead = { depth: fine, x: Math.floor((rest.w / 2 - rest.cam.ox) / S / side + 2 / side + (rest.w / 2 / S) / side), y: cell.y };
  const wanted = P.wantedPlates(g, sc).map(key), atRest = P.wantedPlates(g, rest).map(key);
  assert.ok(wanted.length > atRest.length && atRest.every(k => wanted.includes(k)), 'the places swept are wanted besides the screen');
  assert.equal(keyOf(ahead) !== null, wanted.includes(key(ahead)));
  const nears = view.map(p => keyOf(p).near), east = view.filter(p => P.squaresOfPlate(g, p)[0] > P.squaresOfPlate(g, cell)[0]);
  assert.ok(east.length > 0 && keyOf(east[east.length - 1]).near < keyOf(cell).near, 'the plates east, where it goes, are nearer');
  assert.ok(nears.every(n => n >= 0 && n < 1));
});

test('a fast zoom out passes through its levels: it asks for the level it settles at and its parent, and none between; zoom in predicts detail', () => {
  const k = 2 ** -5, sc = going(moved(0, 0, k)), settle = P.levelsAt(g, S * k * 2).fine;
  assert.equal(P.fastZoom(sc.cam, sc.then), true);
  const depths = new Set(P.wantedPlates(g, sc).map(p => p.depth));
  assert.ok(depths.has(settle) && depths.has(settle - 1));
  assert.ok(!depths.has(fine) && !depths.has(fine - 1), 'the levels it passes through are not asked');
  assert.ok(!P.fastZoom(rest.cam, going(moved(0, 0, 1 / 1.2)).then), 'a slow zoom out is not fast');
  const m = new P.CameraMotion(), at = t => ({ s: S * 2 ** (t / 100), ox: 195 - 10 * S * 2 ** (t / 100), oy: 422 - 10 * S * 2 ** (t / 100) });
  for (let t = 0; t <= 100; t += 20) m.note(t, at(t), 390, 844, 0);
  assert.equal(m.ahead(at(100), 390, 844).s, at(100).s * 8, 'zoom prediction is bounded to three octaves');
  const focal = { x: 100, y: 300 }, pinch = new P.CameraMotion();
  const pinchAt = t => ({ s: S * 2 ** (t / 100), ox: focal.x - 10 * S * 2 ** (t / 100), oy: focal.y - 10 * S * 2 ** (t / 100) });
  for (let t = 0; t <= 100; t += 20) pinch.note(t, pinchAt(t), 390, 844, 0);
  const now = pinchAt(100), predicted = pinch.ahead(now, 390, 844, focal);
  assert.ok(Math.abs((focal.x - predicted.ox) / predicted.s - (focal.x - now.ox) / now.s) < 1e-9, 'pinch focal point stays fixed');
  assert.ok(Math.abs((focal.y - predicted.oy) / predicted.s - (focal.y - now.oy) / now.s) < 1e-9);
  assert.ok(!P.fastZoom(at(100), m.ahead(at(100), 390, 844)));
});

test('a three-octave pinch wants the whole source window at the destination', () => {
  const sc = going(moved(0, 0, 8)), destination = P.thenScreen(g, sc), target = P.levelsAt(g, sc.then.s * sc.dpr).fine;
  assert.equal(target - fine, 3);
  const wanted = new Set(P.wantedPlates(g, sc).map(key)), rank = P.rankOf(g, sc, () => false);
  for (const cell of P.cellsInView(g, destination, target)) for (const p of P.windowOf(g, cell, target)) {
    assert.ok(wanted.has(key(p)), `depth ${p.depth} is wanted`);
    assert.ok(Number.isFinite(rank(p)), `depth ${p.depth} has a rank`);
  }
});

test('the rank of the tiles of the trees is the nearness to where the camera is going, none beyond the places swept', () => {
  const near = P.squaresRank(g, rest, P.squaresOfPlate(g, view[0])), far = P.squaresRank(g, rest, [10 + 100, 10, 10 + 101, 11]);
  assert.ok(near >= 0 && near < 1);
  assert.equal(far, Infinity);
});

test('the pace is the speed of the camera: none at rest or unsampled, rising to one with a zoom or a pan, the same samples as the look ahead', () => {
  const at = (z, x = 0) => ({ s: S * 2 ** z, ox: 195 - 10 * S * 2 ** z - x, oy: 422 - 10 * S * 2 ** z }), still = new P.CameraMotion(), zoom = new P.CameraMotion(), pan = new P.CameraMotion(), fast = new P.CameraMotion();
  for (let t = 0; t <= 100; t += 20) { still.note(t, at(0), 390, 844, 0); zoom.note(t, at(t / 10000), 390, 844, 0); pan.note(t, at(0, t * 0.039), 390, 844, 0); fast.note(t, at(t / 100 * 5), 390, 844, 0); }
  assert.equal(still.pace(100, 390, 844), 0);
  assert.ok(Math.abs(zoom.pace(100, 390, 844) - (1 - Math.exp(-1))) < 0.02, 'a tenth of an octave a second');
  assert.ok(Math.abs(pan.pace(100, 390, 844) - (1 - Math.exp(-1))) < 0.02, 'a tenth of a screen a second');
  assert.ok(fast.pace(100, 390, 844) > 0.99, 'five octaves a second');
  assert.equal(zoom.pace(100 + P.MOTION_WINDOW_MS + 1, 390, 844), 0, 'a camera not sampled for the window is at rest');
});

test('the camera is read from its last samples: the motion of the middle and the scale, a moment ahead, cut at a screen', () => {
  const m = new P.CameraMotion(), cam = t => ({ s: S, ox: -10 * S - t * 0.5, oy: -10 * S });
  for (let t = 0; t <= 200; t += 20) m.note(t, cam(t), 390, 844, 0);
  const then = m.ahead(cam(200), 390, 844);
  assert.ok(Math.abs(then.ox - (cam(200).ox - 0.5 * P.LOOKAHEAD_MS)) < 1e-6, 'it goes on at the same speed, to the east');
  assert.equal(then.s, S, 'its scale stays');
  const still = new P.CameraMotion();
  still.note(0, cam(0), 390, 844, 0); still.note(50, cam(0), 390, 844, 0);
  assert.deepEqual(still.ahead(cam(0), 390, 844), cam(0), 'at rest it is where it is');
  const jump = new P.CameraMotion();
  jump.note(0, cam(0), 390, 844, 0); jump.note(16, { ...cam(0), ox: cam(0).ox - 1e6 }, 390, 844, 0);
  assert.ok(Math.abs(jump.ahead({ ...cam(0), ox: cam(0).ox - 1e6 }, 390, 844).ox - (cam(0).ox - 1e6)) <= 390 + 1e-6, 'a jump is cut at one screen');
});

test('over a globe the camera that comes round the seam is not a jump', () => {
  const m = new P.CameraMotion(), w = 32, s = 100, at = x => ({ s, ox: 195 - x * s, oy: 0 });
  m.note(0, at(31.9), 390, 844, w); m.note(16, at(32.1 - w), 390, 844, w);
  const then = m.ahead(at(32.1 - w), 390, 844), cx = (195 - then.ox) / s;
  assert.ok(cx > 0.1 && cx <= 0.1 + 390 / s + 1e-9, 'it goes on east of the seam, cut at a screen, not back across the map');
});
