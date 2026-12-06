// Where the page marks herds (web/src/herd-places.ts, web/src/herd-way.ts) is where the GPU draws them
// (web/shaders/lib/herd_marks.wgsl, lib/herd_way.wgsl), and a herd goes its way as an animal does. Run after `npx tsc -p .`
// (`npm run build` deletes the compiled modules): `node --test test/herd-places.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plain, ANIMALS } from './kit.mjs';

const code = ['data', 'fields', 'earth', 'between', 'animal-form', 'kills', 'herd-way', 'herds', 'herd-places'].map(plain).join('\n');
const { siteOf, herdsOf, herdAt, lowbias, unit, wayAt, wayNumbers, SITES_SIDE } = new Function('ANIMALS', `${code}\nreturn { siteOf, herdsOf, herdAt, lowbias, unit, wayAt, wayNumbers, SITES_SIDE };`)(ANIMALS);
const SLOTS = 8, DAY_S = 86400;
// Ground with no liquid on it, and no tile at all (the page's `liquidAt` answers null where it holds no tile).
const dry = () => 0, untiled = () => null;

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
  const cellM = 2000, herds = herdsOf(null, { cells: [cell], flows: [] }, 8, 8, SLOTS, cellM, new Uint8Array(64), dry);
  // A cell's members are split over its squares whole (herds.ts `split`), so the herds hold the whole members.
  assert.equal(herds.reduce((a, d) => a + d.members, 0), 1001 + 45);
  // No herd stands in a wet square.
  const wet = new Uint8Array(64); wet[3 * 8 + 3] = 1;
  assert.ok(herdsOf(null, { cells: [cell], flows: [] }, 8, 8, SLOTS, cellM, wet, untiled).every(d => d.sx === 2));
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

// herd_marks.wgsl `herd_home`: a herd's home is the first of `HOME_TRIES` tries in its site cell that is dry (the liquid over
// it under 0.12 m); a herd with none is not drawn.
test('a herd whose first home is under liquid takes the next dry try; one with no dry try is dropped', () => {
  const cell = { cell: 0, west: 2, north: 3, east: 3, south: 4, slots: [{ slot: 0, root: 0, adults: 300, young: 30, adultKg: 2.5, youngKg: 0.3, genes, roam: 2.24, walk: 0.67 }] };
  const cellM = 1250, sp = cellM / SITES_SIDE, takers = { cells: [cell], flows: [] }, wetNone = new Uint8Array(64);
  const herds = herdsOf(null, takers, 8, 8, SLOTS, cellM, wetNone, dry);
  assert.ok(herds.length >= 2);
  const first = herds[0], [a, b] = first.seed, [cx, cy] = siteOf(first.sx, first.sy, first.slot, first.rank, SLOTS);
  const [ix, iy] = [first.sx * SITES_SIDE + cx, first.sy * SITES_SIDE + cy];
  // The tries as the shader draws them (`home_try`): the first near the cell's middle, the others anywhere in the cell.
  const tries = [0, 1, 2].map(k => k === 0
    ? [(ix + 0.5 + (unit(a, b, 1) - 0.5) * 0.3) * sp, (iy + 0.5 + (unit(a, b, 2) - 0.5) * 0.3) * sp]
    : [(ix + unit(a, b, 20 + k)) * sp, (iy + unit(a, b, 30 + k)) * sp]);
  // (A herd's home is kept from its square's corner.)
  const fromCorner = ([x, y]) => [x - first.sx * cellM, y - first.sy * cellM];
  assert.deepEqual(first.home, fromCorner(tries[0]));
  // Liquid `m` deep at the first `n` tries of this herd and nowhere else.
  const under = (n, m) => (x, y) => (tries.slice(0, n).some(([tx, ty]) => Math.hypot(x - tx, y - ty) < 1e-6) ? m : 0);
  const homeOf = list => list.find(d => d.sx === first.sx && d.slot === first.slot && d.rank === first.rank)?.home;
  const run = liquid => herdsOf(null, takers, 8, 8, SLOTS, cellM, wetNone, liquid);
  assert.deepEqual(homeOf(run(under(1, 1))), fromCorner(tries[1]));
  assert.deepEqual(homeOf(run(under(2, 1))), fromCorner(tries[2]));
  assert.equal(homeOf(run(under(3, 1))), undefined);
  assert.equal(run(under(3, 1)).length, herds.length - 1);
  // Liquid that only wets the animal (under 0.12 m) leaves the home where it is; 0.12 m hides the herd wholly.
  assert.deepEqual(homeOf(run(under(3, 0.05))), fromCorner(tries[0]));
  assert.deepEqual(homeOf(run(under(1, 0.12))), fromCorner(tries[1]));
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

// A herd is one animal: each is drawn as one of its slot's two, and the herds of a slot hold the first in about the share the pick gives.
test('a herd is drawn as one animal of its slot\'s two, in the share the pick gives across its herds', () => {
  const { pickOf } = new Function('ANIMALS', `${code}\nreturn { pickOf };`)(ANIMALS);
  const big = { slot: 0, root: 0, adults: 400000, young: 50000, adultKg: 60, youngKg: 5, genes, roam: 2.89, walk: 0.97 };
  const pick = pickOf({ kg: 60, ...genes });
  const herds = herdsOf(null, { cells: [{ cell: 0, west: 0, north: 0, east: 7, south: 7, slots: [big] }], flows: [] }, 8, 8, SLOTS, 2000, new Uint8Array(64), dry);
  assert.ok(herds.length >= 20);
  assert.ok(herds.every(d => d.animal === pick.first || d.animal === pick.second));
  const share = herds.filter(d => d.animal === pick.first).length / herds.length;
  if (pick.first !== pick.second) assert.ok(Math.abs(share - pick.share) < 0.15, `${share} against ${pick.share}`);
});
