// Where the page marks herds (web/src/herd-places.ts, web/src/herd-way.ts) is where the GPU draws them
// (web/shaders/lib/herd_marks.wgsl, lib/herd_way.wgsl), and a herd goes its way as an animal does. Run after `npx tsc -p .`
// (`npm run build` deletes the compiled modules): `node --test test/herd-places.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain, ANIMALS } from './kit.mjs';

const code = ['data', 'fields', 'earth', 'between', 'animal-form', 'kills', 'herd-way', 'herds', 'herd-places'].map(plain).join('\n');
const { siteOf, herdsOf, herdAt, lowbias, wayAt, wayNumbers, SITES_SIDE } = new Function('ANIMALS', `${code}\nreturn { siteOf, herdsOf, herdAt, lowbias, wayAt, wayNumbers, SITES_SIDE };`)(ANIMALS);
const SLOTS = 8, DAY_S = 86400;

// herd_marks.wgsl `site_of` turned back, as the GPU's lattice walks it: the slot and rank of a square's site cell.
function herdAt_gpu(sx, sy, lx, ly) {
  const m = SITES_SIDE, h = lowbias(sx, sy, 51), stride = (h & 2047) * 2 + 1, start = (h >>> 11) & 4095;
  const g = (stride * (lx + m * ly) + start) & (m * m - 1), each = (m * m) / SLOTS;
  return [Math.floor(g / each), g % each];
}

test('each slot and rank of a square has its home at the site the GPU gives it', () => {
  for (const [sx, sy] of [[0, 0], [5, 17], [31, 2]]) {
    for (let slot = 0; slot < SLOTS; slot++) {
      for (const rank of [0, 1, 7, 511]) {
        const [lx, ly] = siteOf(sx, sy, slot, rank, SLOTS);
        assert.deepEqual(herdAt_gpu(sx, sy, lx, ly), [slot, rank]);
      }
    }
  }
});

const genes = { reach: -0.5, keep: 311, coat: 0.5, enzyme: -6.5, strength: -0.5 };
const cell = { cell: 0, west: 2, north: 3, east: 4, south: 4, slots: [
  { slot: 0, root: 0, adults: 900, young: 101, adultKg: 2.5, youngKg: 0.3, genes, roam: 2.24, walk: 0.67 },
  { slot: 3, root: 1, adults: 40, young: 5, adultKg: 60, youngKg: 5, genes, roam: 2.89, walk: 0.97 },
] };

test('every member stands in some herd, and a herd keeps to its square', () => {
  const cellM = 2000, herds = herdsOf(null, { cells: [cell], flows: [] }, 8, 8, SLOTS, cellM, new Uint8Array(64));
  // A cell's members are split over its squares whole (herds.ts `split`), so the herds hold the whole members.
  assert.equal(herds.reduce((a, d) => a + d.members, 0), 1001 + 45);
  // No herd stands in a wet square.
  const wet = new Uint8Array(64); wet[3 * 8 + 3] = 1;
  assert.ok(herdsOf(null, { cells: [cell], flows: [] }, 8, 8, SLOTS, cellM, wet).every(d => d.sx === 2));
  for (const d of herds) {
    for (const [years, ms] of [[0, 0], [0.3, 5e6], [7.9, 9e8]]) {
      const [x, y] = herdAt(d, years, ms, cellM);
      assert.ok(x >= d.sx * cellM && x <= (d.sx + 1) * cellM && y >= d.sy * cellM && y <= (d.sy + 1) * cellM);
    }
  }
});

test('a herd walks at its walking speed, and its ways over a day add to its day range', () => {
  const n = wayNumbers(60, 2.89, 0.97, false, 2000), seed = [12345, 3], home = [1000, 1000];
  let walked = 0, fastest = 0, [last] = [wayAt(seed, home, 2000, n, 10, 3, 0)];
  const step = 2;
  for (let s = step; s <= DAY_S; s += step) {
    const now = wayAt(seed, home, 2000, n, 10, 3, s), d = Math.hypot(now.at[0] - last.at[0], now.at[1] - last.at[1]);
    walked += d; fastest = Math.max(fastest, d / step); last = now;
  }
  // The meander's speed swings about its mean (lib/herd_way.wgsl `WAY_RATE`), so a day's way and the fastest step are near,
  // not at, the day range and the walking speed.
  assert.ok(walked > 0.6 * n.dayM && walked < 1.6 * n.dayM, `a day's way of ${walked.toFixed(0)} m for a day range of ${n.dayM.toFixed(0)} m`);
  assert.ok(fastest > 0.5 * n.speed && fastest < 2 * n.speed, `at most ${fastest.toFixed(2)} m/s for a walk of ${n.speed} m/s`);
});
