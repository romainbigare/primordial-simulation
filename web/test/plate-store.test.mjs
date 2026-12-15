// The plates' slots (web/src/plate-store.ts): plates go leaves first. Run after `npx tsc -p .`: `node --test test/plate-store.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P, screenOf, worldOf } from './plate-kit.mjs';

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
