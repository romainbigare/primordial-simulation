import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { Flames, SMOKE_NEAR_M } = new Function('between', 'notMade', 'spend',
  `${plain('layout')}\n${plain('flames')}\nreturn { Flames, SMOKE_NEAR_M };`)({ ground: () => 0 }, () => [], () => {});

test('fire requests tree depth only for visible light or smoke, using display pixels', () => {
  const local = { prepare() {}, binds: () => ({}), flameBox: (_share, _view, far) => (far ? [0, 0, 32, 32] : null) };
  const layer = new Flames(local);
  layer.land = { lawBinds: () => ({}) };
  const frame = mpp => ({ ox: 0, oy: 0, w: 390, h: 675, s: 2000 / (3 * mpp), d: 3,
    waiting: [], map: { cellM: 2000, w: 32, h: 32 }, moment: { share: 0.5, fireMs: 0 } });
  const run = mpp => {
    const f = frame(mpp), calls = [], { moves, trees } = layer.frame(f);
    layer.draw({ draw(name) { calls.push(name); } }, f, {});
    return [moves, trees, ...calls];
  };
  assert.deepEqual(run(SMOKE_NEAR_M * 2), [true, true, 'flames']);
  assert.deepEqual(run(SMOKE_NEAR_M / 2), [false, false]);
  local.flameBox = () => [0, 0, 1, 1];
  assert.deepEqual(run(SMOKE_NEAR_M / 2), [true, true, 'flames']);
});
