import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const modules = () => new Function(`${['ground-types', 'cost', 'ground-delivery'].map(plain).join('\n')}\nreturn { GroundDelivery, keyOf, total };`)();
const tiles = Array.from({ length: 12 }, (_, x) => ({ depth: 5, x, y: 3 }));

test('a late screen never acknowledges a replacement tile, and repeated screens count only once', () => {
  const { GroundDelivery, keyOf, total } = modules(), d = new GroundDelivery(), key = keyOf(5, 0, 3);
  const ask = () => d.want([tiles[0]], () => false, () => false);
  const first = {}, next = {};
  ask(); d.builtPlate(first, [tiles[0]]);
  d.evicted(key);
  ask(); d.uploaded(key); d.builtPlate(next, [tiles[0]]);
  d.displayed(first);
  assert.equal(d.reporting, true);
  d.displayed(next); d.displayed(next);
  assert.equal(d.reporting, false);
  assert.equal(total('ground first visible'), 1);
  assert.equal(total('ground unused eviction'), 1);
  assert.equal(total('ground upload'), 1);
});

test('unused speculative tiles shrink prediction and useful ones restore it', () => {
  const { GroundDelivery, keyOf, total } = modules(), d = new GroundDelivery();
  d.want(d.predict(tiles), () => false, () => false);
  for (const p of tiles.slice(0, 4)) d.evicted(keyOf(p.depth, p.x, p.y));
  const reduced = d.predict(tiles);
  assert.ok(reduced.length >= 1 && reduced.length < 4);
  d.want(reduced, () => false, () => false);
  const slot = {};
  d.builtPlate(slot, reduced);
  d.displayed(slot);
  assert.ok(d.predict(tiles).length >= reduced.length);
  assert.ok(d.predict(tiles).length <= 4);
  assert.equal(total('ground prediction used'), reduced.length);
  d.clear();
  assert.equal(d.reporting, false);
});
