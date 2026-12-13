// The plates' slots (web/src/plate-store.ts). Run after `npx tsc -p .`: `node --test test/plate-store.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P, worldOf } from './plate-kit.mjs';

const at = x => ({ depth: 5, x, y: 0 });
/** A store of `n` slots where the plates of the columns in `pins` may not be given up. */
const storeOf = (n, pins = new Set()) => new P.PlateStore(n, s => pins.has(s.at.x));
const fill = (store, n, version = 1) => Array.from({ length: n }, (_, x) => { const slot = store.take(at(x), version, 0, x); store.whole(slot); return slot; });

test('a whole plate is found by its place and version, and not before it is whole', () => {
  const store = storeOf(4), slot = store.take(at(0), 1, 0, 0);
  assert.equal(store.best(at(0), 1), null);
  store.whole(slot);
  assert.equal(store.best(at(0), 1), slot);
  assert.equal(store.best(at(0), 2), null);
});

test('take never gives a pinned slot, gives the least recently used, and returns null when all are pinned', () => {
  const pins = new Set(), store = storeOf(3, pins), slots = fill(store, 3);
  store.touch(slots[0], 10);
  pins.add(1);
  assert.equal(store.take(at(9), 1, 0, 11), slots[2], 'the oldest of those not pinned');
  assert.equal(store.best(at(2), 1), null, 'its plate is gone');
  pins.add(0); pins.add(9);
  assert.equal(store.take(at(8), 1, 0, 12), null);
  assert.equal(store.counts().evicted, 1);
});

test('a plate drawn again takes another slot and replaces the old one when it is whole', () => {
  const store = storeOf(3), [first] = fill(store, 1), again = store.take(at(0), 1, 7, 5);
  assert.notEqual(again, first);
  assert.equal(store.best(at(0), 1), first, 'the old one shows meanwhile');
  store.whole(again);
  assert.equal(store.best(at(0), 1), again);
  assert.equal(store.slot(first), null);
  assert.ok(store.fresh(at(0), 1, 7) && !store.fresh(at(0), 1, 0));
});

test('retire frees the versions before one, and clear frees all', () => {
  const store = storeOf(4);
  fill(store, 2, 1);
  const kept = store.take(at(5), 2, 0, 3);
  store.whole(kept);
  store.retire(2);
  assert.equal(store.best(at(0), 1), null);
  assert.equal(store.best(at(5), 2), kept);
  store.clear();
  assert.equal(store.best(at(5), 2), null);
  assert.equal(store.counts().held, 0);
  assert.notEqual(store.take(at(0), 3, 0, 4), null);
});

test('stale marks the whole plates under a rectangle, and only those', () => {
  const g = worldOf(32), store = storeOf(4);
  fill(store, 3);
  const [x0, y0, x1, y1] = P.squaresOfPlate(g, at(1));
  const hit = store.stale(g, [x0 + 0.1, y0 + 0.1, x1 - 0.1, y1 - 0.1]);
  assert.deepEqual(hit, [at(1)]);
  assert.ok(!store.fresh(at(1), 1, 0) && store.fresh(at(0), 1, 0));
  assert.equal(store.stale(g, null).length, 3);
});

test('carry makes the whole plates outside a rectangle the same plates of the next version, and they live as long as it does', () => {
  const g = worldOf(32), store = storeOf(4), slots = fill(store, 3);
  const [x0, y0, x1, y1] = P.squaresOfPlate(g, at(1));
  store.carry(g, [x0 + 0.1, y0 + 0.1, x1 - 0.1, y1 - 0.1], 1, 2);
  assert.equal(store.best(at(0), 2), slots[0]);
  assert.equal(store.best(at(2), 2), slots[2]);
  assert.equal(store.best(at(1), 2), null, 'the plate under the rectangle is drawn again');
  assert.equal(store.best(at(0), 1), slots[0], 'the version before shows it as before');
  store.retire(2);
  assert.equal(store.best(at(0), 2), slots[0], 'retiring the version before gives up none of the carried');
  assert.equal(store.best(at(1), 1), null);
});

test('a plate in hand when its assets are outgrown comes whole stale, so it is drawn again', () => {
  const store = storeOf(3), other = fill(store, 1, 1)[0], slot = store.take(at(7), 1, 4, 1);
  store.outgrow(s => s.assets < 8);
  store.whole(slot);
  assert.equal(store.slot(slot).assets, P.STALE_ASSETS);
  assert.equal(store.slot(other).assets, P.STALE_ASSETS);
  const fresh = store.take(at(5), 1, 8, 1);
  store.outgrow(s => s.assets < 8);
  store.whole(fresh);
  assert.equal(store.slot(fresh).assets, 8, 'assets that are large enough stay');
});
