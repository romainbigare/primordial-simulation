// The slots of the plates' arrays and the depth the field keeps to (web/src/plate-budget.ts, plate-grid.ts `levelsAt`): a version pending is drawn beside the version shown, at every zoom
// of the tallest phone. Run after `npx tsc -p .`: `node --test test/plate-budget.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P, fieldOf, pathsOf, screenOf, worldOf } from './plate-kit.mjs';

const SCREEN = { w: 390 * 2, h: 844 * 2 }, SLOTS = [184, 220, P.slotsFor(708)];
const key = a => P.keyOf(a.depth, a.x, a.y);
const MPP = [0.02, 0.05, 0.1, 0.3, 0.5, 1, 2, 3, 4, 5, 8, 12.2, 20, 60];
const PLACES = [[16.1, 15.9], [12.83, 7.41], [25.66, 19.12], [5.2, 26.7], [21.77, 12.9]];

test('the slots and the layers they bring (colour with the lit layers, trees with the blank, two water arrays, the sink) are within the layers given', () => {
  for (const layers of [400, 708, 1056]) {
    const slots = P.slotsFor(layers), used = n => (n + P.WATER_LAYERS) + (n + 1) + 2 * P.WATER_LAYERS + 2;
    assert.ok(used(slots) <= layers && used(slots + 1) > layers, `${layers} layers`);
  }
});

test('the field is cut to the depth the slots hold, never otherwise, and the cut is continuous', () => {
  for (const slots of SLOTS) {
    const g = worldOf(32, 0, undefined, { slots, ...SCREEN }), free = worldOf(32), base = P.baseCount(g);
    let last = null;
    for (let m = 0.02; m <= 200; m *= 2 ** 0.05) {
      const px = 2000 / m * 2, lv = P.levelsAt(g, px), asked = P.levelsAt(free, px);
      assert.equal(lv.fine, asked.fine - lv.cut);
      assert.ok(lv.fine === g.meta.depths[0] || 2 * P.mirrorMost(g, lv.fine, px) + base <= slots, `${m} m/px: depth ${lv.fine} fits ${slots} slots`);
      if (lv.cut > 0) assert.ok(2 * P.mirrorMost(g, asked.fine, px) + base > slots, 'cut only where the deeper depth does not fit');
      if (last && lv.cut === 0 && last.cut === 0) assert.ok(Math.abs(lv.zoom - last.zoom) < 0.2, 'the level moves smoothly where nothing is cut');
      last = lv;
    }
  }
});

test('the version shown and the version pending, side by side, fit the slots at every zoom of the tallest phone', () => {
  for (const slots of SLOTS) {
    const g = worldOf(32, 0, undefined, { slots, ...SCREEN }), base = [];
    for (let depth = 3; depth < 3 + P.BASE_DEPTHS; depth++) for (let y = 0; y < 2 ** (depth - 3); y++) for (let x = 0; x < 2 ** (depth - 3); x++) base.push({ depth, x, y });
    for (const mpp of MPP) {
      for (const [x, y] of PLACES) {
        const s = 2000 / mpp, sc = screenOf(x, y, s, 390, 844, 2), lv = P.levelsAt(g, s * 2);
        const held = pathsOf(g, sc, lv.fine, () => 1), field = fieldOf(g, sc, held), store = new P.PlateStore(slots);
        const mirror = P.mirrorOf(g, field, held), reads = P.fieldReads(g, field, held);
        assert.ok(mirror.length <= P.mirrorMost(g, lv.fine, s * 2), `${mpp} m/px at (${x}, ${y}): the mirror (${mirror.length}) is within the most it can hold`);
        const spared = new Set([...reads.map(r => key(r.at)), ...base.map(key)]), mirrorKeys = new Set(mirror.map(key));
        const place = (at, version, aside, spare) => { const slot = store.take(at, version, p => (P.isBase(g, p) ? -1 : 1), aside, spare); if (slot !== null) store.whole(slot, at, version); return slot; };
        for (const at of [...base, ...reads.map(r => r.at), ...mirror]) if (!store.best(at)) place(at, 1, false);
        const spare = p => spared.has(key(p)) || mirrorKeys.has(key(p));
        const refused = [...mirror, ...base].filter(at => place(at, 2, true, spare) === null);
        assert.equal(refused.length, 0, `${slots} slots, ${mpp} m/px at (${x}, ${y}): ${refused.length} of ${mirror.length} plates of the mirror have no slot`);
      }
    }
  }
});
