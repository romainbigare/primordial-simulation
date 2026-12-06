// Where the page marks herds (web/src/herd-places.ts) is where the GPU draws them (web/shaders/lib/herd_marks.wgsl). Run
// after `npx tsc -p .` (`npm run build` deletes the compiled modules): `node --test test/herd-places.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The modules as the page holds them: one scope, imports and exports taken out (build.mjs `plain`).
const plain = n => readFileSync(new URL(`../dist/.js/${n}.js`, import.meta.url), 'utf8').replace(/^import .*$/gm, '').replace(/^export \{\};$/gm, '').replace(/^export /gm, '');
const code = ['data', 'fields', 'earth', 'animal-form', 'kills', 'herds', 'herd-places'].map(plain).join('\n');
const ANIMALS = { entries: [{ name: 'rabbit', length_m: 0.45, walk: 0, graze: false }, { name: 'roe_deer', length_m: 1.2, walk: 0, graze: false }] };
const { siteOf, herdsOf, herdAt, lowbias, unit, SITES_SIDE, SITE_DRIFT } = new Function('ANIMALS', `${code}\nreturn { siteOf, herdsOf, herdAt, lowbias, unit, SITES_SIDE, SITE_DRIFT };`)(ANIMALS);
const SLOTS = 8;
// Ground with no liquid on it, and no tile at all (the page's `liquidAt` answers null where it holds no tile).
const dry = () => 0, untiled = () => null;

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
  const cellM = 1250, herds = herdsOf(null, { cells: [cell], flows: [] }, 8, 8, SLOTS, cellM, new Uint8Array(64), dry);
  // A cell's members are split over its squares whole (herds.ts `split`), so the herds hold the whole members.
  assert.equal(herds.reduce((a, d) => a + d.members, 0), 1001 + 45);
  // No herd stands in a wet square.
  const wet = new Uint8Array(64); wet[3 * 8 + 3] = 1;
  assert.ok(herdsOf(null, { cells: [cell], flows: [] }, 8, 8, SLOTS, cellM, wet, untiled).every(d => d.sx === 2));
  const sp = cellM / SITES_SIDE;
  for (const d of herds) {
    assert.ok(d.sx >= 2 && d.sx < 4 && d.sy === 3);
    for (const years of [0, 0.3, 7.9]) {
      const [x, y] = herdAt(d, years, cellM);
      assert.ok(Math.abs(x - d.home[0]) <= SITE_DRIFT * sp + 1e-9 && Math.abs(y - d.home[1]) <= SITE_DRIFT * sp + 1e-9);
    }
  }
});

// herd_marks.wgsl `herd_home`: a herd's home is the first of `HOME_TRIES` tries in its site cell that is dry (the liquid over
// it under 0.12 m); a herd with none is not drawn.
test('a herd whose first home is under liquid takes the next dry try; one with no dry try is dropped', () => {
  const genes = { reach: -0.5, keep: 311, coat: 0.5, enzyme: -6.5 };
  const cell = { cell: 0, west: 2, north: 3, east: 3, south: 4, slots: [{ slot: 0, root: 0, adults: 300, young: 30, adultKg: 2.5, youngKg: 0.3, genes }] };
  const cellM = 1250, sp = cellM / SITES_SIDE, takers = { cells: [cell], flows: [] }, wetNone = new Uint8Array(64);
  const herds = herdsOf(null, takers, 8, 8, SLOTS, cellM, wetNone, dry);
  assert.ok(herds.length >= 2);
  const first = herds[0], [a, b] = first.seed, [cx, cy] = siteOf(first.sx, first.sy, first.slot, first.rank, SLOTS);
  const [ix, iy] = [first.sx * SITES_SIDE + cx, first.sy * SITES_SIDE + cy];
  // The tries as the shader draws them (`home_try`): the first near the cell's middle, the others anywhere in the cell.
  const tries = [0, 1, 2].map(k => k === 0
    ? [(ix + 0.5 + (unit(a, b, 1) - 0.5) * 0.3) * sp, (iy + 0.5 + (unit(a, b, 2) - 0.5) * 0.3) * sp]
    : [(ix + unit(a, b, 20 + k)) * sp, (iy + unit(a, b, 30 + k)) * sp]);
  assert.deepEqual(first.home, tries[0]);
  // Liquid `m` deep at the first `n` tries of this herd and nowhere else.
  const under = (n, m) => (x, y) => (tries.slice(0, n).some(([tx, ty]) => Math.hypot(x - tx, y - ty) < 1e-6) ? m : 0);
  const homeOf = list => list.find(d => d.sx === first.sx && d.slot === first.slot && d.rank === first.rank)?.home;
  const run = liquid => herdsOf(null, takers, 8, 8, SLOTS, cellM, wetNone, liquid);
  assert.deepEqual(homeOf(run(under(1, 1))), tries[1]);
  assert.deepEqual(homeOf(run(under(2, 1))), tries[2]);
  assert.equal(homeOf(run(under(3, 1))), undefined);
  assert.equal(run(under(3, 1)).length, herds.length - 1);
  // Liquid that only wets the animal (under 0.12 m) leaves the home where it is; 0.12 m hides the herd wholly.
  assert.deepEqual(homeOf(run(under(3, 0.05))), tries[0]);
  assert.deepEqual(homeOf(run(under(1, 0.12))), tries[1]);
  // Where no tile is held a herd is judged by its square: a wet square has none, a dry square keeps its first home.
  assert.equal(herdsOf(null, takers, 8, 8, SLOTS, cellM, wetNone, untiled).length, herds.length);
  assert.equal(herdsOf(null, takers, 8, 8, SLOTS, cellM, new Uint8Array(64).fill(1), untiled).length, 0);
});

// The badges cut animal k's icon from the sheet at k times its side (herd-badges.ts `ghost`): the sheet holds one icon for each
// animal baked, in the baked order, or each animal from a missing one on is drawn as another's.
test('the icons sheet holds one icon for each animal baked', () => {
  const baked = JSON.parse(readFileSync(new URL('../textures/animals.json', import.meta.url), 'utf8')).entries.length;
  const sheet = readFileSync(new URL('../textures/animal-icons.png', import.meta.url));
  const [width, height] = [sheet.readUInt32BE(16), sheet.readUInt32BE(20)];
  assert.equal(width, baked * height);
});
