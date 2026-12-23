// The plates' slots (web/src/plate-store.ts). Run after `npx tsc -p .`: `node --test test/plate-store.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P, screenOf, worldOf } from './plate-kit.mjs';

const at = x => ({ depth: 5, x, y: 0 });
/** The reach of a plate: its column, so the column with the largest number is given up first. */
const byColumn = p => p.x;
const storeOf = n => new P.PlateStore(n);
const draw = (store, x, version, aside = false, rankOf = byColumn) => { const slot = store.take(at(x), version, rankOf, aside); store.whole(slot, at(x), version); return slot; };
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

const due = (store, x) => store.slot(store.best(at(x))).due;

test('a change is due in the plates that read it, cut to each one, and joins what was due, whole or still being drawn', () => {
  const g = worldOf(32), store = storeOf(5);
  fill(store, 3);
  const [x0, y0, x1, y1] = P.squaresOfPlate(g, at(1)), w = x1 - x0;
  store.change(g, [x0 + 0.4 * w, y0 + 0.4 * w, x0 + 0.5 * w, y0 + 0.5 * w]);
  assert.ok(store.fresh(at(0)) && !store.fresh(at(1)) && store.fresh(at(2)));
  assert.deepEqual(due(store, 1), [x0 + 0.4 * w, y0 + 0.4 * w, x0 + 0.5 * w, y0 + 0.5 * w]);
  const partial = store.take(at(1), 1, byColumn);
  store.change(g, [x0 + 0.6 * w, y0 + 0.4 * w, x0 + 0.7 * w, y0 + 0.5 * w]);
  assert.deepEqual(due(store, 1), [x0 + 0.4 * w, y0 + 0.4 * w, x0 + 0.7 * w, y0 + 0.5 * w]);
  assert.ok(store.slot(partial).due, 'the plate in hand may have drawn that part already');
  store.change(g, null);
  assert.deepEqual(due(store, 1), P.plateRect(g, at(1)));
  assert.equal(store.slot(store.best(at(1))).at.x, 1);
  assert.ok(x1 > x0 && y1 > y0);
});

test('a terrain edit outside a close plate is due at its edge: its sampled ground reaches past it', () => {
  const g = worldOf(32), store = storeOf(1);
  const depth = Array.from({ length: 30 }, (_, i) => g.meta.depths[0] + i).find(d => P.texelM(g, d) < P.GROUP_GROUND_UNTIL_M);
  const plate = { depth, x: 10, y: 10 }, slot = store.take(plate, 1, () => 0);
  store.whole(slot, plate, 1);
  const [, y0, x1, y1] = P.plateRect(g, plate), reach = P.GROUP_GROUND_REACH_M / g.map.cell_m;
  store.change(g, [x1 + reach * 0.5, (y0 + y1) * 0.5, x1 + reach * 0.75, (y0 + y1) * 0.5 + 1e-6]);
  assert.equal(store.fresh(plate), false);
  assert.equal(store.slot(slot).due[2], x1, 'cut to the plate');
});

test('take never gives up a plate the caller spares, aside or kept', () => {
  const tight = storeOf(2), kept = draw(tight, 1, 1), beside = draw(tight, 2, 2, true, () => 1);
  assert.equal(tight.take(at(9), 2, () => 1, true, p => p.x === 1 || p.x === 2), null, 'both are spared');
  assert.equal(tight.take(at(9), 2, () => 1, true, p => p.x === 1), beside, 'the one not spared is given up');
  assert.notEqual(kept, beside);
});

test('retire gives up the whole plates kept that the version shown has left, and not those aside', () => {
  const store = storeOf(3), old = draw(store, 1, 1), now = draw(store, 2, 2), aside = draw(store, 3, 3, true);
  store.retire(s => s.version < 2);
  assert.equal(store.best(at(1)), null);
  assert.equal(store.best(at(2)), now);
  assert.equal(store.aside(at(3)), aside);
  assert.notEqual(old, now);
});

const g = worldOf(32), [d0] = g.meta.depths;
const hash = n => { let h = n * 2654435761 >>> 0; h ^= h >>> 15; return (h * 2246822519 >>> 0) / 2 ** 32; };

test('random pans and zooms, drawn coarse first, on a store too small for them never leave a plate held without its parent', () => {
  for (const slots of [30, 60, 120]) {
    const store = new P.PlateStore(slots);
    let seed = 1, rand = () => hash(seed++);
    for (let step = 0; step < 400; step++) {
      const mpp = 0.02 * 10 ** (rand() * 4), s = 2000 / mpp, sc = screenOf(rand() * 32, rand() * 32, s, 390, 844, 2), fine = P.levelsAt(g, s * 2).fine;
      const wanted = new Map();
      for (const c of P.cellsInView(g, sc, fine)) for (let d = d0; d <= fine; d++) { const p = P.ancestorAt(c, d); wanted.set(P.keyOf(p.depth, p.x, p.y), p); }
      const rank = new Map([...wanted.keys()].map(k => [k, rand()]));
      const spare = p => rank.has(P.keyOf(p.depth, p.x, p.y)) && rank.get(P.keyOf(p.depth, p.x, p.y)) < 0.3;
      for (const p of [...wanted.values()].sort((a, b) => a.depth - b.depth)) {
        if (store.best(p) !== null || (p.depth > d0 && store.best(P.parentOf(p)) === null)) continue;
        const slot = store.take(p, 1, q => (P.isBase(g, q) ? -1 : rank.get(P.keyOf(q.depth, q.x, q.y)) ?? 1 + hash(P.keyOf(q.depth, q.x, q.y))), false, spare);
        if (slot !== null) store.whole(slot, p, 1);
      }
      for (let i = 0; i < store.size; i++) {
        const held = store.slot(i);
        if (held?.whole && held.at.depth > d0) assert.notEqual(store.best(P.parentOf(held.at)), null, `${slots} slots, step ${step}: plate ${held.at.depth}/${held.at.x}/${held.at.y} is held without its parent`);
      }
    }
  }
});

test('focus revision follows visible residency across completion, replacement, swap and eviction', () => {
  const store = storeOf(2);
  const initial = store.revision;
  draw(store, 3, 1);
  const shown = store.revision;
  assert.ok(shown > initial);
  draw(store, 3, 2, true);
  assert.equal(store.revision, shown);
  store.swap();
  const swapped = store.revision;
  assert.ok(swapped > shown);
  draw(store, 3, 3);
  assert.ok(store.revision > swapped);
  draw(store, 2, 3);
  const full = store.revision;
  store.take(at(1), 3, byColumn);
  assert.ok(store.revision > full);
  assert.equal(store.best(at(3)), null);
});

test('a ground rebuild makes every plate that read the ground due whole', () => {
  const g = worldOf(32), store = storeOf(4), first = draw(store, 0, 1), other = draw(store, 1, 1);
  const incoming = draw(store, 0, 2, true), partial = store.take(at(2), 2, byColumn, true);
  for (const i of [first, incoming, partial]) store.slot(i).ground = [at(5), at(7)];
  store.slot(other).ground = [at(5)];
  store.changeGround(p => P.plateRect(g, p), p => p.x === 7);
  for (const i of [first, incoming, partial]) assert.deepEqual(store.slot(i).due, P.plateRect(g, store.slot(i).at));
  assert.ok(store.fresh(at(1)));
});

test('a version of places shown leaves its boxes due in the plates kept of before, which stay on the screen', () => {
  const g = worldOf(32), store = storeOf(3), slots = fill(store, 3);
  const [x0, y0, x1, y1] = P.plateRect(g, at(1)), mid = [(x0 + x1) / 2, (y0 + y1) / 2];
  const box = [mid[0], mid[1], mid[0] + 0.001, mid[1] + 0.001];
  store.outdate(g, [box], 1);
  assert.ok([0, 1, 2].every(x => store.fresh(at(x))), 'a plate of the version itself holds its boxes');
  store.outdate(g, [box], 2);
  assert.deepEqual([0, 1, 2].map(x => store.best(at(x))), slots, 'each is still shown');
  assert.deepEqual([0, 1, 2].map(x => store.fresh(at(x))), [true, false, true]);
  assert.deepEqual(due(store, 1), box);
});

test('a plate drawn aside starts from the one aside there, else from the one kept', () => {
  const store = storeOf(4), kept = draw(store, 0, 1);
  assert.equal(store.before(at(0), true), kept);
  const aside = draw(store, 0, 2, true);
  assert.equal(store.before(at(0), true), aside);
  assert.equal(store.before(at(0), false), kept);
  assert.equal(store.before(at(1), false), null);
});
