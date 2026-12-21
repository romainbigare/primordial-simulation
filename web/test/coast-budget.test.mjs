// Run after compiling the page's TypeScript: node --test test/coast-budget.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';
import { P, worldOf } from './plate-kit.mjs';

const { plateSlots } = new Function(`${plain('plate-budget')}\nreturn { plateSlots };`)();
const arraysOf = touch => new Function('TOUCH_SCREEN', 'PLATE_SIDE', `${['plate-side', 'plate-budget', 'plate-arrays'].map(plain).join('\n')}\nreturn PlateArrays;`)(touch, P.PLATE_SIDE);

test('cache slots are bounded by the normal budget and the hardware', () => {
  for (const layers of [400, P.LAYERS_TOUCH, P.LAYERS_POINTER]) for (const max of [73, 128, 185, 256, 2048]) {
    const normal = Math.min(P.slotsFor(layers), max - 1);
    assert.equal(plateSlots(layers, max, false), normal);
    assert.equal(plateSlots(layers, max, true), Math.min(normal, 226));
  }
});

test('arrays use the selected count, with a tree layer for every slot and unchanged water', () => {
  for (const touch of [false, true]) for (const mode of ['cache', '', 'other']) for (const max of [128, 256, 2048]) {
    const made = [], gpu = { maxLayers: () => max, texture: (label, _w, _h, format, layers) => {
      assert.ok(layers <= max, `${label} exceeds hardware`);
      const texture = { label, format, layers }; made.push(texture); return texture;
    } };
    const Arrays = arraysOf(touch), arrays = new Arrays(gpu, mode === 'cache' ? 'cache' : 'normal');
    const slots = plateSlots(touch ? P.LAYERS_TOUCH : P.LAYERS_POINTER, max, mode === 'cache');
    assert.equal(arrays.slots, slots);
    assert.deepEqual(made.map(t => t.layers), [slots, slots, slots, slots + 1]);
    for (let slot = 0; slot < slots; slot++) {
      const layer = arrays.takeTrees(slot, 1);
      assert.ok(layer > 0 && layer < arrays.trees.layers);
      assert.equal(arrays.side(slot), layer);
    }
    assert.equal(arrays.stolen().trees, 0);
    assert.equal(arrays.motionA.layers, P.WATER_LAYERS);
    assert.equal(arrays.motionB.layers, P.WATER_LAYERS);
  }
});

test('the capped grid fits both versions at high zoom on a tall phone', () => {
  const slots = plateSlots(P.LAYERS_TOUCH, 2048, true);
  const grid = worldOf(32, 0, undefined, { slots, w: 780, h: 1688 });
  const base = P.baseCount(grid);
  const normal = worldOf(32, 0, undefined, { slots: P.slotsFor(P.LAYERS_TOUCH), w: 780, h: 1688 });
  for (let mpp = 0.0125; mpp <= 200; mpp *= 2 ** 0.05) {
    const px = 4000 / mpp, level = P.levelsAt(grid, px);
    if (level.fine > grid.meta.depths[0]) assert.ok(2 * P.mirrorMost(grid, level.fine, px) + base <= slots);
    assert.ok(level.fine >= P.levelsAt(normal, px).fine - 1, `${mpp} m/px loses more than one depth`);
  }
  assert.ok(P.levelsAt(grid, 4000 / 0.0125).fine >= 17);
});

test('the three stops on the reference phone retain their target level and blend', () => {
  const grid = compact => P.gridOf({ size: 256, gutter: 1, depths: [5, 13] },
    { w: 32, h: 32, cell_m: 2000, square_depth: 2 }, 320000, 2,
    { w: 774, h: 1340, slots: plateSlots(P.LAYERS_TOUCH, 256, compact) });
  for (const scale of [4000, 40000, 320000]) {
    assert.deepEqual(P.levelsAt(grid(true), scale), P.levelsAt(grid(false), scale));
  }
});

test('the memory control keeps identical slot and tree assignments with full physical storage', () => {
  const gpu = { maxLayers: () => 256, texture: (label, w, h, format, layers) => ({ label, w, h, format, layers }) };
  const Arrays = arraysOf(true), compact = new Arrays(gpu, 'cache'), matched = new Arrays(gpu, 'matched');
  assert.equal(matched.slots, compact.slots);
  assert.equal(matched.colour.layers, new Arrays(gpu).colour.layers);
  assert.ok(matched.colour.layers > compact.colour.layers);
  for (let i = 0; i < compact.slots; i++) assert.equal(matched.takeTrees(i, 1), compact.takeTrees(i, 1));
  for (const slot of [0, 4, 6]) {
    compact.release(slot); matched.release(slot);
    assert.equal(matched.takeTrees(slot, 2), compact.takeTrees(slot, 2));
  }
  assert.equal(matched.motionA.layers, compact.motionA.layers);
});
