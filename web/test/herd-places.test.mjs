// Where the page marks herds (web/src/herd-places.ts) is where the GPU draws them (web/shaders/lib/herd_marks.wgsl). Run
// after `npx tsc -p .` (`npm run build` deletes the compiled modules): `node --test test/herd-places.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The modules as the page holds them: one scope, imports and exports taken out (build.mjs `plain`).
const plain = n => readFileSync(new URL(`../dist/.js/${n}.js`, import.meta.url), 'utf8').replace(/^import .*$/gm, '').replace(/^export \{\};$/gm, '').replace(/^export /gm, '');
const code = ['data', 'fields', 'earth', 'animal-form', 'kills', 'herds', 'herd-places'].map(plain).join('\n');
const ANIMALS = { entries: [{ name: 'rabbit', length_m: 0.45, walk: 0, graze: false }, { name: 'roe_deer', length_m: 1.2, walk: 0, graze: false }] };
const { siteOf, herdsOf, herdAt, lowbias, SITES_SIDE, SITE_DRIFT } = new Function('ANIMALS', `${code}\nreturn { siteOf, herdsOf, herdAt, lowbias, SITES_SIDE, SITE_DRIFT };`)(ANIMALS);
const SLOTS = 8;

// herd_marks.wgsl `herd_at`, as the GPU computes it: the slot and rank of a square's site cell.
function herdAt_gpu(sx, sy, lx, ly) {
  const m = SITES_SIDE, h = lowbias(sx, sy, 51), stride = (h & 2047) * 2 + 1, start = (h >>> 11) & 4095;
  const g = (stride * (lx + m * ly) + start) & (m * m - 1), each = (m * m) / SLOTS;
  return [Math.floor(g / each), g % each];
}

test('each slot and rank of a square is at the site the GPU gives it', () => {
  for (const [sx, sy] of [[0, 0], [5, 17], [31, 2]]) {
    for (let slot = 0; slot < SLOTS; slot++) {
      for (const rank of [0, 1, 7, 511]) {
        const [lx, ly] = siteOf(sx, sy, slot, rank, SLOTS);
        assert.deepEqual(herdAt_gpu(sx, sy, lx, ly), [slot, rank]);
      }
    }
  }
});

test('every member stands in some herd, and a herd stays within its drift of home', () => {
  const genes = { reach: -0.5, keep: 311, coat: 0.5, enzyme: -6.5 };
  const cell = { cell: 0, west: 2, north: 3, east: 4, south: 4, slots: [
    { slot: 0, root: 0, adults: 900, young: 101, adultKg: 2.5, youngKg: 0.3, genes },
    { slot: 3, root: 1, adults: 40, young: 5, adultKg: 47, youngKg: 5, genes },
  ] };
  const cellM = 1250, herds = herdsOf(null, { cells: [cell], flows: [] }, 8, 8, SLOTS, cellM, new Uint8Array(64));
  // A cell's members are split over its squares whole (herds.ts `split`), so the herds hold the whole members.
  assert.equal(herds.reduce((a, d) => a + d.members, 0), 1001 + 45);
  // No herd stands in a wet square.
  const wet = new Uint8Array(64); wet[3 * 8 + 3] = 1;
  assert.ok(herdsOf(null, { cells: [cell], flows: [] }, 8, 8, SLOTS, cellM, wet).every(d => d.sx === 2));
  const sp = cellM / SITES_SIDE;
  for (const d of herds) {
    assert.ok(d.sx >= 2 && d.sx < 4 && d.sy === 3);
    for (const years of [0, 0.3, 7.9]) {
      const [x, y] = herdAt(d, years, cellM);
      assert.ok(Math.abs(x - d.home[0]) <= SITE_DRIFT * sp + 1e-9 && Math.abs(y - d.home[1]) <= SITE_DRIFT * sp + 1e-9);
    }
  }
});
