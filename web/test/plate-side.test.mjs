// Which layer of a side array a plate's slot holds (web/src/plate-side.ts). Run after `npx tsc -p .`: `node --test test/plate-side.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { SideMap } = new Function(`${plain('plate-side')}\nreturn { SideMap };`)();

test('a slot keeps its layer, and no layer below the first is given', () => {
  const m = new SideMap(4, 1), a = m.take(10, 1);
  assert.ok(a >= 1 && a < 4);
  assert.equal(m.take(10, 2), a);
  assert.equal(m.of(10), a);
  assert.equal(m.of(11), null);
  const others = [11, 12].map(slot => m.take(slot, 3));
  assert.equal(new Set([a, ...others]).size, 3);
  assert.ok(others.every(l => l >= 1));
});

test('a full map gives the layer used least recently, and its slot loses it', () => {
  const m = new SideMap(3), layers = [0, 1, 2].map(slot => m.take(slot, slot));
  m.touch(0, 10);
  const stolen = m.take(7, 11);
  assert.equal(stolen, layers[1]);
  assert.equal(m.of(1), null);
  assert.equal(m.of(0), layers[0]);
  assert.equal(m.stolen, 1);
  assert.equal(m.stolenInUse, 0, 'the slot was last used at frame 1, ten frames before');
});

test('a layer taken from a slot used within two frames is counted as in use', () => {
  const m = new SideMap(2);
  m.take(0, 10); m.take(1, 11);
  m.take(5, 12);
  assert.equal(m.stolen, 1);
  assert.equal(m.stolenInUse, 1, 'slot 0 was used at frame 10, two frames before');
  m.take(6, 20);
  assert.equal(m.stolen, 2);
  assert.equal(m.stolenInUse, 1, 'slot 1 was used at frame 11, nine frames before');
});

test('a released layer is the first given again, and clear gives all back', () => {
  const m = new SideMap(3), layers = [0, 1, 2].map(slot => m.take(slot, slot));
  m.release(2);
  assert.equal(m.take(5, 20), layers[2]);
  m.clear();
  assert.deepEqual([0, 1, 2, 5].map(s => m.of(s)), [null, null, null, null]);
});
