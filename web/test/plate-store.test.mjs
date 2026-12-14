// The plates' slots (web/src/plate-store.ts). Run after `npx tsc -p .`: `node --test test/plate-store.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P, worldOf } from './plate-kit.mjs';

const at = x => ({ depth: 5, x, y: 0 });
/** The reach of a plate: its column, so the column with the largest number is given up first. */
const byColumn = p => p.x;
const storeOf = n => new P.PlateStore(n);
const draw = (store, x, version, aside = false, reachOf = byColumn) => { const slot = store.take(at(x), version, reachOf, aside); store.whole(slot, at(x), version); return slot; };
const fill = (store, n, version = 1) => Array.from({ length: n }, (_, x) => draw(store, x, version));

test('a whole plate is found by its place, and not before it is whole', () => {
  const store = storeOf(4), slot = store.take(at(0), 1, byColumn);
  assert.equal(store.best(at(0)), null);
  store.whole(slot, at(0), 1);
  assert.equal(store.best(at(0)), slot);
  assert.equal(store.best(at(1)), null);
});

test('take gives up the plate of most reach, never one of less reach than the new, and returns null where there is none', () => {
  const store = storeOf(3), slots = fill(store, 3);
  assert.equal(store.take(at(7), 1, p => (p.x === 7 ? 1.5 : p.x)), slots[2], 'column 2 is the farthest');
  assert.equal(store.best(at(2)), null, 'its plate is gone');
  assert.equal(store.take(at(9), 1, byColumn), null, 'the new plate is farther than all held');
  assert.equal(store.counts().evicted, 1);
});

test('a plate drawn again takes another slot and replaces the old one when it is whole', () => {
  const store = storeOf(3), [first] = fill(store, 1), again = store.take(at(0), 2, byColumn);
  assert.notEqual(again, first);
  assert.equal(store.best(at(0)), first, 'the old one shows meanwhile');
  store.whole(again, at(0), 2);
  assert.equal(store.best(at(0)), again);
  assert.equal(store.slot(first), null);
  assert.ok(store.fresh(at(0)));
});

test('a new month stales nothing and throws nothing away: the plates kept show, each of the version it was drawn of', () => {
  const store = storeOf(6), slots = fill(store, 3, 1);
  draw(store, 3, 2);
  assert.deepEqual([0, 1, 2, 3].map(x => store.best(at(x)) !== null), [true, true, true, true]);
  assert.deepEqual([0, 1, 2, 3].map(x => store.slot(store.best(at(x))).version), [1, 1, 1, 2]);
  assert.equal(store.best(at(0)), slots[0]);
});

test('a plate drawn aside shows only once swapped, and all that were drawn aside are swapped in one call', () => {
  const store = storeOf(8), kept = fill(store, 3, 1), aside = [0, 1, 2].map(x => draw(store, x, 2, true));
  assert.deepEqual([0, 1, 2].map(x => store.best(at(x))), kept, 'the plates kept show while those aside are drawn');
  assert.deepEqual([0, 1, 2].map(x => store.aside(at(x))), aside);
  store.swap();
  assert.deepEqual([0, 1, 2].map(x => store.best(at(x))), aside, 'the whole set shows at once');
  assert.deepEqual([0, 1, 2].map(x => store.aside(at(x))), [null, null, null]);
  assert.deepEqual(kept.map(s => store.slot(s)), [null, null, null], 'the plates they replace are given up');
});

test('a plate half drawn aside is never given up for room, and is drawn on in place after a swap', () => {
  const store = storeOf(2), kept = draw(store, 1, 1), half = store.take(at(0), 2, byColumn, true);
  assert.equal(store.take(at(5), 3, () => 0), kept, 'the plate kept is the one to give: the plate aside is not');
  assert.equal(store.take(at(6), 3, () => 0), null, 'the plate in hand and the plate aside are never given up');
  store.swap();
  store.whole(half, at(0), 2);
  assert.equal(store.best(at(0)), half, 'drawn on after the swap, it shows in place');
});

test('a refresh let go gives up its plates aside and shows none', () => {
  const store = storeOf(4), kept = fill(store, 2, 1);
  draw(store, 0, 2, true);
  store.dropAside();
  assert.equal(store.aside(at(0)), null);
  assert.equal(store.best(at(0)), kept[0]);
  store.swap();
  assert.equal(store.best(at(0)), kept[0]);
  assert.equal(store.counts().held, 2);
});

test('a plate that lands after its slot was given up, or given to another, is no more', () => {
  const store = storeOf(2), slot = store.take(at(0), 2, byColumn, true);
  store.dropAside();
  store.whole(slot, at(0), 2);
  assert.equal(store.best(at(0)), null);
  const other = store.take(at(1), 3, byColumn);
  assert.equal(other, slot);
  store.whole(slot, at(0), 2);
  assert.equal(store.best(at(0)), null);
  assert.equal(store.best(at(1)), null, 'it is not whole: the late call named another plate');
});

test('clear frees all', () => {
  const store = storeOf(4);
  fill(store, 2, 1);
  draw(store, 3, 2, true);
  store.clear();
  assert.equal(store.best(at(0)), null);
  assert.equal(store.aside(at(3)), null);
  assert.equal(store.counts().held, 0);
  assert.notEqual(store.take(at(0), 3, byColumn), null);
});

test('stale marks the whole plates under a rectangle, and only those', () => {
  const g = worldOf(32), store = storeOf(4);
  fill(store, 3);
  const [x0, y0, x1, y1] = P.squaresOfPlate(g, at(1));
  const hit = store.stale(g, [x0 + 0.1, y0 + 0.1, x1 - 0.1, y1 - 0.1]);
  assert.deepEqual(hit, [at(1)]);
  assert.ok(!store.fresh(at(1)) && store.fresh(at(0)));
  assert.equal(store.stale(g, null).length, 3);
});

test('a plate taken aside never gives up a plate the caller spares, and a plate aside goes before a plate kept of the same reach', () => {
  const store = storeOf(3), kept = draw(store, 1, 1), asideSlot = draw(store, 2, 2, true, () => 1), other = draw(store, 3, 1, false, () => 1);
  assert.equal(store.take(at(9), 2, () => 1, true, p => p.x === 3), asideSlot, 'equal reach: the plate aside, not the kept ones');
  assert.notEqual(kept, other);
  const tight = storeOf(1), only = draw(tight, 1, 1);
  assert.equal(tight.take(at(2), 2, () => 1, true, p => p.x === 1), null, 'the plate spared is never given up');
  assert.equal(tight.take(at(2), 2, () => 1, true), only);
});

test('retire gives up the whole plates kept that the version shown has left, and not those aside', () => {
  const store = storeOf(3), old = draw(store, 1, 1), now = draw(store, 2, 2), aside = draw(store, 3, 3, true);
  store.retire(s => s.version < 2);
  assert.equal(store.best(at(1)), null);
  assert.equal(store.best(at(2)), now);
  assert.equal(store.aside(at(3)), aside);
  assert.notEqual(old, now);
});
