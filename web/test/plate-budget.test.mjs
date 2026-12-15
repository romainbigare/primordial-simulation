// The slots of the plates' arrays (web/src/plate-budget.ts): a version pending is drawn beside the version shown, at every zoom of the tallest phone.
// Run after `npx tsc -p .`: `node --test test/plate-budget.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P, fieldOf, pathsOf, screenOf, worldOf } from './plate-kit.mjs';

const TALL = [390, 844, 2];
const slots = need => { const total = P.layersFor(need); return total - Math.max(2, Math.round(total * P.WATER_SHARE)); };

test('the layers hold the plates asked for, and no more than one plate past them', () => {
  for (const need of [1, 50, 184, 267, 349, 500]) {
    assert.ok(slots(need) >= need && slots(need) - need <= 1, `${need} plates`);
  }
});

test('the version shown and the version pending, side by side, fit the slots the tallest phone is given, at every zoom', () => {
  const g = worldOf(32), need = P.slotsNeeded(...TALL), count = slots(need), base = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) for (let depth = 3; depth < 3 + P.BASE_DEPTHS; depth++) if (x < 2 ** (depth - 3) && y < 2 ** (depth - 3)) base.push({ depth, x, y });
  for (const mpp of [0.02, 0.05, 0.1, 0.3, 0.5, 1, 2, 3, 4, 5]) {
    for (const [x, y] of [[16.1, 15.9], [12.83, 7.41], [25.66, 19.12], [5.2, 26.7]]) {
      const s = 2000 / mpp, sc = screenOf(x, y, s, ...TALL.slice(0, 2), TALL[2]), lv = P.levelsAt(g, s * TALL[2]);
      const held = pathsOf(g, sc, lv.fine, () => 1), field = fieldOf(g, sc, held), store = new P.PlateStore(count);
      const mirror = P.mirrorOf(g, field, held), spared = new Set([...P.fieldReads(g, field, held).map(r => P.keyOf(r.at.depth, r.at.x, r.at.y)), ...base.map(b => P.keyOf(b.depth, b.x, b.y))]);
      const place = (at, version, aside, spare) => { const slot = store.take(at, version, p => (P.isBase(g, p) ? -1 : 1), aside, spare); if (slot !== null) store.whole(slot, at, version); return slot; };
      for (const at of [...base, ...P.fieldReads(g, field, held).map(r => r.at), ...mirror]) if (!store.best(at)) place(at, 1, false);
      const mirrorKeys = new Set(mirror.map(a => P.keyOf(a.depth, a.x, a.y)));
      const spare = p => spared.has(P.keyOf(p.depth, p.x, p.y)) || mirrorKeys.has(P.keyOf(p.depth, p.x, p.y));
      const refused = [...mirror, ...base].filter(at => place(at, 2, true, spare) === null);
      assert.equal(refused.length, 0, `${mpp} m/px at (${x}, ${y}): ${refused.length} of ${mirror.length} plates of the mirror have no slot (${count} slots)`);
    }
  }
});
