import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { Flames, SoftTarget, SMOKE_NEAR_M } = new Function('between', 'notMade', 'spend',
  `${plain('layout')}\n${plain('soft-target')}\n${plain('flames')}\nreturn { Flames, SoftTarget, SMOKE_NEAR_M };`)({ ground: () => 0 }, () => [], () => {});

test('fire requests tree depth only for visible light or smoke, using display pixels', () => {
  const box = b => ({ ground: b ? [b] : [], flames: b ? [b] : [], smoke: b });
  const local = { prepare() {}, binds: () => ({}), boxes: (_share, _view, far) => box(far ? [0, 0, 32, 32] : null) };
  const layer = new Flames(local, () => ({}));
  layer.land = { lawBinds: () => ({}) };
  const frame = mpp => ({ ox: 0, oy: 0, w: 390, h: 675, s: 2000 / (3 * mpp), d: 3,
    waiting: [], budget: { embers: 1 }, map: { cellM: 2000, w: 32, h: 32 }, moment: { share: 0.5, fireMs: 0 } });
  const target = { pass: () => ({ draw() {}, end() {} }), texture: (_l, w, h) => ({ w, h }), drop() {} };
  const run = mpp => {
    const calls = [], soft = new SoftTarget(), f = { ...frame(mpp), gpu: target, soft };
    soft.add = name => calls.push(name);
    const { moves, trees } = layer.frame(f);
    const pass = { draw(name) { calls.push(name); } };
    layer.draw(pass, f, {});
    calls.push('soft');
    layer.above(pass, f, {});
    return [moves, trees, ...calls];
  };
  assert.deepEqual(run(SMOKE_NEAR_M * 2), [true, true, 'fire_smoke', 'fire_ground', 'soft', 'fire_flames']);
  assert.deepEqual(run(SMOKE_NEAR_M / 2), [false, false, 'soft']);
  local.boxes = () => box([0, 0, 1, 1]);
  assert.deepEqual(run(SMOKE_NEAR_M / 2), [true, true, 'fire_smoke', 'fire_ground', 'soft', 'fire_flames']);
});
