// The plates' grid: addresses, the ground a plate reads, and the depths a scale shows (web/src/plate-grid.ts). Run after
// `npx tsc -p .`: `node --test test/plate-grid.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P, worldOf } from './plate-kit.mjs';

const g = worldOf(32), [d0] = g.meta.depths;

test('a plate covers the squares of the ground tile with its key, and its parent holds it', () => {
  assert.deepEqual(P.squaresOfPlate(g, { depth: d0, x: 0, y: 0 }), [0, 0, 32, 32]);
  assert.deepEqual(P.squaresOfPlate(g, { depth: d0 + 2, x: 3, y: 1 }), [24, 8, 32, 16]);
  const p = { depth: d0 + 5, x: 21, y: 6 }, up = P.parentOf(p), [a, b, c, d] = P.squaresOfPlate(g, p), [e, f, h, i] = P.squaresOfPlate(g, up);
  assert.deepEqual(up, { depth: d0 + 4, x: 10, y: 3 });
  assert.ok(e <= a && f <= b && h >= c && i >= d);
  assert.deepEqual(P.ancestorAt(p, d0 + 1), { depth: d0 + 1, x: 1, y: 0 });
  assert.equal(P.texelM(g, d0 + 1), P.texelM(g, d0) / 2);
});

test('the finest plate has a texel no larger than a drawn pixel at the closest zoom', () => {
  assert.ok(P.texelM(g, g.top) * 80 * 2 <= 1 + 1e-9 && P.texelM(g, g.top - 1) * 80 * 2 > 1);
});

test('the ground a plate reads is under its squares, grown by the reach, inside the map, at its own depth less the step', () => {
  const plate = { depth: d0 + 4, x: 3, y: 3 }, own = P.groundUnder(g, plate, 0);
  assert.deepEqual(own, [{ depth: d0 + 4, x: 3, y: 3 }]);
  const grown = P.groundUnder(g, plate, 1000 * 2000);
  assert.ok(grown.length > own.length && grown.every(t => t.depth === d0 + 4 && t.x >= 0 && t.y >= 0 && t.x < 16 && t.y < 16));
  assert.equal(P.groundUnder(worldOf(32, 1), plate, 0)[0].depth, d0 + 3);
  assert.equal(P.groundUnder(worldOf(32, 1), { depth: d0, x: 0, y: 0 }, 0)[0].depth, d0);
  assert.equal(P.groundUnder(g, { depth: g.meta.depths[1] + 3, x: 0, y: 0 }, 0)[0].depth, g.meta.depths[1]);
});

const SCALES = Array.from({ length: 4000 }, (_, i) => 1e-2 * 2 ** (i / 100));

test('the depth shown never falls as the scale grows, and a texel is stretched by at most the softest', () => {
  let last = -1;
  for (const s of SCALES) {
    const lv = P.levelsAt(g, s);
    assert.ok(lv.fine >= last);
    last = lv.fine;
    const texelPx = s * P.squaresOf(g.meta, g.map, lv.fine) / P.PLATE_PX;
    if (lv.fine > d0 && lv.fine < g.top) assert.ok(texelPx <= P.PLATE_SOFTEST_PX + 1e-9 && texelPx > P.PLATE_SOFTEST_PX / 2 - 1e-9);
  }
  assert.equal(P.levelsAt(g, 1e-9).fine, d0);
  assert.equal(P.levelsAt(g, 1e12).fine, g.top);
});

test('the mix is 0 or 1 outside its band, continuous through a zoom and 1 only at a switch', () => {
  let last = P.levelsAt(g, SCALES[0]);
  for (const s of SCALES) {
    const lv = P.levelsAt(g, s), octaves = Math.log2(s / P.PLATE_SOFTEST_PX), since = octaves - Math.ceil(octaves) + 1;
    assert.ok(lv.mix >= 0 && lv.mix <= 1);
    if (since >= P.MIX_BAND) assert.equal(lv.mix, 0);
    // what the screen shows: the finer depth by 1 - mix, its parent by mix, as a number of levels
    const shown = lv.fine - lv.mix * (lv.fine - lv.coarse), before = last.fine - last.mix * (last.fine - last.coarse);
    if (lv.fine > d0 && lv.fine < g.top && last.fine > d0 && last.fine < g.top) assert.ok(Math.abs(shown - before) < 0.1, `jump at ${s}`);
    last = lv;
  }
});
