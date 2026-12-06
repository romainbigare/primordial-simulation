// A herd goes its way as an animal does (web/src/herd-way.ts, the CPU's line-for-line copy of web/shaders/lib/herd_way.wgsl,
// over the ground of web/src/herd-ground.ts that both read): at its walking speed, as far a day as a mammal of its mass, round
// liquid and not through it, to the water once a day, and a hunter about its prey. Run after `npx tsc -p .`:
// `node --test test/herd-way.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plain } from './kit.mjs';

const code = ['between', 'herd-ground', 'herd-way'].map(plain).join('\n');
const { wayAt, hunterWay, wayNumbers, squareGround, WAY_MIRRORS, GRID, SHORES, GROUND_NONE } = new Function(`${code}\nreturn { wayAt, hunterWay, wayNumbers, squareGround, WAY_MIRRORS, GRID, SHORES, GROUND_NONE };`)();
const DAY_S = 86400, SIDE = 2000;

test('the CPU repeats the numbers of the shaders it mirrors', () => {
  const shader = ['herd_way', 'herd_ground'].map(n => readFileSync(new URL(`../shaders/lib/${n}.wgsl`, import.meta.url), 'utf8')).join('\n');
  const consts = new Map([...shader.matchAll(/^const (\w+) = (?:vec\df\(([^)]*)\)|([-\d.]+)u?);/gm)].map(m => [m[1], m[2] ? m[2].split(',').map(Number) : Number(m[3])]));
  for (const [name, value] of Object.entries({ ...WAY_MIRRORS, GRID, SHORES, GROUND_NONE })) assert.deepEqual(consts.get(name), value, name);
});

test('a herd walks at its walking speed, and its ways over a day add to its day range', () => {
  const n = wayNumbers(60, 1.5, 2.89, -0.5, 0.97, false, -1, SIDE), r = { seed: [12345, 3], home: [1000, 1000], ground: null, side: SIDE, n };
  let walked = 0, fastest = 0, last = wayAt(r, 10, 3, 0);
  const step = 2;
  for (let s = step; s <= DAY_S; s += step) {
    const now = wayAt(r, 10, 3, s), d = Math.hypot(now.at[0] - last.at[0], now.at[1] - last.at[1]);
    walked += d; fastest = Math.max(fastest, d / step); last = now;
  }
  // The meander's speed swings about its mean (lib/herd_way.wgsl `WAY_RATE`), and a stop is chosen about it, so a day's way
  // is near, not at, the day range.
  assert.ok(walked > 0.6 * n.dayM && walked < 1.6 * n.dayM, `a day's way of ${walked.toFixed(0)} m for a day range of ${n.dayM.toFixed(0)} m`);
  assert.ok(fastest > 0.5 * n.speed && fastest < 1.01 * n.speed, `at most ${fastest.toFixed(2)} m/s for a walk of ${n.speed} m/s`);
});

// A square of ground with a round pond 1 m deep, of radius `POND_M` about (`POND`), on a gentle slope; its bank deepens
// by `bank` m a metre.
const POND = [700, 1100], POND_M = 260;
const pondOf = bank => (x, y) => ({ h: 0.01 * x, twi: 7.5, liquid: Math.min(Math.max((POND_M - Math.hypot(x - POND[0], y - POND[1])) * bank, 0), 1), ponded: true });
const pondGround = pondOf(1);

test('a square\'s ground marks the cells under liquid and finds the waterline of its shores', () => {
  const g = squareGround(pondGround, 0, 0, SIDE), c = SIDE / GRID;
  for (let k = 0; k < GRID * GRID; k++) {
    // (A cell is wet where liquid stands at its middle or a corner.)
    const i = k % GRID, j = Math.floor(k / GRID), wetAt = (x, y) => Math.hypot(x * c - POND[0], y * c - POND[1]) < POND_M - 0.12;
    const inside = [[0.5, 0.5], [0, 0], [1, 0], [0, 1], [1, 1]].some(([u, v]) => wetAt(i + u, j + v));
    assert.equal(g.cells[k] & 1, inside ? 1 : 0);
    // (A slope of 0.01 is under a step of steepness; a wetness index of the mean is a middling lushness.)
    assert.equal(g.cells[k] >> 1, 8 << 3);
  }
  for (let i = 0; i < 4; i++) {
    const [x, y, dx, dy] = g.shores.subarray(4 * i, 4 * i + 4), out = Math.hypot(x - POND[0], y - POND[1]);
    assert.ok(Math.abs(out - POND_M) < 2, `a shore place ${out.toFixed(1)} m from the pond's middle`);
    // The way to the liquid points into the pond.
    assert.ok((dx * (POND[0] - x) + dy * (POND[1] - y)) / out > 0.9);
  }
  // A herd drinks only where it stands in shallow liquid and its heads reach deeper: no shore on a bank too wide for that.
  assert.ok(squareGround(pondOf(0.01), 0, 0, SIDE).shores.every(v => v === 0));
});

test('a herd goes round liquid, and to the water once a day', () => {
  // (A cell is read for liquid at its middle and corners: a pond's edge bulges past them by up to a cell's side squared over
  // eight times its radius, here 7.5 m; the waterline a herd drinks at lies within a metre of the pond's edge.)
  const ground = squareGround(pondGround, 0, 0, SIDE), wet = ([x, y]) => Math.hypot(x - POND[0], y - POND[1]) < POND_M - 7.5;
  const shores = [0, 1, 2, 3].map(i => Array.from(ground.shores.subarray(4 * i, 4 * i + 2)));
  for (const seed of [[12345, 3], [777, 0], [4242, 9]]) {
    const r = { seed, home: [1000, 1000], ground, side: SIDE, n: wayNumbers(400, 2.5, 2.9, -0.6, 1.3, false, -1, SIDE) };
    // Five days of the real clock, counted on from the first (its seconds run past a day): each stay at a shore whole.
    const stays = [];
    let inStay = false;
    for (let s = 0; s < 5 * DAY_S; s += 20) {
      const { at } = wayAt(r, 10, 0, s), there = shores.some(p => Math.hypot(at[0] - p[0], at[1] - p[1]) < 1);
      assert.ok(!wet(at), `herd ${seed} in the pond at ${at.map(v => v.toFixed(0))}, ${s} s`);
      if (there && !inStay) stays.push(0);
      if (there) stays[stays.length - 1] += 20;
      inStay = there;
    }
    // It drinks through one bout and its rest each day (a cycle of two hours, less its walk there), and only then.
    assert.ok(stays.length >= 4 && stays.length <= 6, `${stays.length} stays at the water in five days`);
    for (const t of stays.slice(1, -1)) assert.ok(t > 0.75 * 7200 && t <= 7200, `${t} s at the water`);
  }
});

test('a hunter keeps about its prey herd as the prey goes its way', () => {
  const prey = { seed: [99, 1], home: [500, 1500], ground: null, side: SIDE, n: wayNumbers(60, 1.5, 2.89, -0.5, 0.97, false, -1, SIDE) };
  const hunter = { seed: [5150, 0], home: [1500, 400], ground: null, side: SIDE, n: wayNumbers(35, 1.4, 3.0, -0.5, 1.2, true, 0, SIDE) };
  let near = 0, own = 0;
  for (let s = 0; s < DAY_S; s += 300) {
    const p = wayAt(prey, 10, 0, s).at, h = hunterWay(hunter, () => prey, 10, 0, s).at, alone = wayAt(hunter, 10, 0, s).at;
    near += Math.hypot(h[0] - p[0], h[1] - p[1]); own += Math.hypot(alone[0] - p[0], alone[1] - p[1]);
  }
  assert.ok(near < 0.3 * own, `a hunter ${(near / 288).toFixed(0)} m from its prey on the mean, ${(own / 288).toFixed(0)} m on its own way`);
});
