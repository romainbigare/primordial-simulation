// The key of a body of the live map and the queue of keys due (web/src/sprite-keys.ts, sprite-due.ts). Run after `npx tsc -p .`: `node --test test/sprite-keys.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain, ANIMALS } from './kit.mjs';

const code = ['layout', 'live-time', 'map-camera', 'live-lod', 'animal-form', 'sprite-keys', 'sprite-due'].map(plain).join('\n');
const { packMotion, packDead, riseOf, keyLooks, DueQueue, KEY_FLOATS, ANIMAL_CODE, CAUSE_CODE, CAUSE_FLAME, REAL_WRAP_S, liveS } = new Function('ANIMALS', `${code}\nreturn { packMotion, packDead, riseOf, keyLooks, DueQueue, KEY_FLOATS, ANIMAL_CODE, CAUSE_CODE, CAUSE_FLAME, REAL_WRAP_S, liveS };`)(ANIMALS);

const CELL = 2000, SITES = 8, SITE = CELL / SITES, f = Math.fround;
const key = over => ({ p0: [120 * CELL + 1234.5678, 77 * CELL + 800.25], v: [0.3, -0.2], t0: 1000, t1: 1100, heading: 0.5, pose: 2, phase0: 0.25, stride: 0.8, animal: 3, lengthM: 1.5, alpha: 1, ...over });

/** The place a body is drawn at, m from a draw's corner, as members.wgsl `key_stand` works it out in 32 bits: the corner is the site cell `whole` and `into` m. */
function foot(row, s, whole, into) {
  const sq = [row[0], row[1]], at = [row[2], row[3]], v = [row[4], row[5]];
  return [0, 1].map(i => f(f(f(f(sq[i] * SITES) - whole[i]) * SITE) + f(f(at[i] + f(v[i] * s)) - into[i])));
}

test('a body at square 120 of a 128 world moves in steps under 5 mm', () => {
  const row = new Float32Array(KEY_FLOATS), k = key({ v: [0.05, -0.03] });
  packMotion(row, k, CELL, 1000);
  // (A view at a very close zoom: the corner is a few metres off the body.)
  const x = k.p0[0], y = k.p0[1], whole = [Math.floor((x - 5) / SITE), Math.floor((y - 5) / SITE)], into = [x - 5 - whole[0] * SITE, y - 5 - whole[1] * SITE];
  let worst = 0, last = foot(row, 0, whole, into);
  for (let i = 1; i <= 2000; i++) {
    const now = foot(row, i * 1e-3, whole, into);
    worst = Math.max(worst, Math.abs(now[0] - last[0]), Math.abs(now[1] - last[1]));
    last = now;
  }
  assert.ok(worst < 0.005, `the biggest step ${worst} m`);
  // (And it is where it should be, to a tenth of a millimetre.)
  const at = foot(row, 2, whole, into);
  assert.ok(Math.abs(at[0] - (x + 0.05 * 2 - (whole[0] * SITE + into[0]))) < 1e-4);
});

test('a key keeps its looks, and a key cut at its start is moved on to its place there', () => {
  const row = new Float32Array(KEY_FLOATS), now = 1e6, k = key({ t0: now - 2500, t1: now + 100, v: [1, 0], p0: [100, 100] });
  packMotion(row, k, CELL, now);
  const looks = keyLooks(row, { animal: 0, cause: 0, pose: 0, lengthM: 0, speed: 0, alpha: 0, draw: 0, since: 0, tree: false, flies: false, t1: 0 });
  assert.equal(looks.animal, 3); assert.equal(looks.pose, 2); assert.equal(looks.cause, 0); assert.ok(Math.abs(looks.speed - 1) < 1e-6);
  // The start is cut to a quarter wrap before now: 2500 s of motion, less 1024, are done.
  const moved = 2500 - REAL_WRAP_S / 4;
  assert.ok(Math.abs(row[0] * CELL + row[2] - (100 + moved)) < 1e-2);
  assert.equal(row[1] * CELL + row[3], 100);
  assert.ok(Math.abs(row[9] - (0.25 + moved / 0.8)) < 1e-3, 'a walker has taken the strides of the cut part');
});

test('a dead body has its cause in its code, lies by its angle and carries the time it appeared', () => {
  const row = new Float32Array(KEY_FLOATS), now = 5e5;
  const d = { p0: [3000, 4000], v: [0, 0], t0: now, t1: now + 4, angle: 1, turn: 0.05, animal: 7, lengthM: 2, cause: CAUSE_FLAME, decay: 0.4, bornS: now - 30, draw: 0.6, z0: 0, vz: 0, roll: 0, leaf: null };
  const due = packDead(row, d, CELL, now);
  assert.equal(due, now + 4);
  assert.equal(row[13], 7 * ANIMAL_CODE + CAUSE_FLAME * CAUSE_CODE + 5);
  assert.ok(Math.abs(row[8] - (1 - Math.PI / 2)) < 1e-6);
  assert.ok(Math.abs(row[15] - liveS((now - 30) * 1000)) < 1e-3);
  assert.equal(keyLooks(row, { animal: 0, cause: 0, pose: 0, lengthM: 0, speed: 0, alpha: 0, draw: 0, since: 0, tree: false, flies: false, t1: 0 }).cause, CAUSE_FLAME);
  // A body that appeared long ago is told to have appeared a quarter wrap ago, so the GPU's difference of times stays right.
  packDead(row, { ...d, bornS: now - 1e5 }, CELL, now);
  assert.ok(Math.abs(row[15] - liveS((now - REAL_WRAP_S / 4) * 1000)) < 1e-3);
});

test('the queue gives the slot due soonest, takes a slot out and moves one', () => {
  const q = new DueQueue(64);
  [[3, 5], [1, 2], [7, 9], [2, 1], [5, 7]].forEach(([slot, due]) => q.set(slot, due));
  assert.equal(q.first, 2); assert.equal(q.soonest, 1);
  q.remove(2); assert.equal(q.first, 1);
  q.set(1, 10); assert.equal(q.first, 3);
  q.remove(3); q.remove(5); q.remove(7);
  assert.equal(q.first, 1); assert.equal(q.size, 1);
  q.remove(1); assert.equal(q.first, -1); assert.equal(q.soonest, Infinity);
  assert.ok(Number.isNaN(q.dueOf(1)));
});

test('the queue holds its order over many slots put in, moved and taken out', () => {
  const q = new DueQueue(512), due = new Map();
  let seed = 7;
  const next = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296;
  for (let i = 0; i < 4000; i++) {
    const slot = Math.floor(next() * 512);
    if (next() < 0.3) { q.remove(slot); due.delete(slot); } else { const d = next() * 100; q.set(slot, d); due.set(slot, d); }
  }
  const sorted = [...due.values()].sort((a, b) => a - b), got = [];
  while (q.size) { got.push(q.soonest); q.remove(q.first); }
  assert.deepEqual(got, sorted);
});

test('a thrown body carries its flight and its look in the fifth texel, and keeps them in its looks', () => {
  const row = new Float32Array(KEY_FLOATS), now = 5e5, T = 2;
  const d = { p0: [3000, 4000], v: [5, 0], t0: now, t1: now + T, angle: 1, turn: 0, animal: 7, lengthM: 2, cause: 1, decay: 0, bornS: now, draw: 0.6, z0: 0, vz: riseOf(0, T), roll: 3, leaf: [0.05, 0.09, 0.02] };
  packDead(row, d, CELL, now);
  assert.equal(KEY_FLOATS, 20);
  assert.ok(Math.abs(row[16]) < 1e-9); assert.ok(Math.abs(row[17] - 9.81) < 1e-5); assert.equal(row[18], 3); assert.ok(row[19] > 1);
  const looks = keyLooks(row, { animal: 0, cause: 0, pose: 0, lengthM: 0, speed: 0, alpha: 0, draw: 0, since: 0, tree: false, flies: false, t1: 0 });
  assert.ok(looks.tree); assert.ok(looks.flies);
  // It comes down where it should: z(T) = 0.
  assert.ok(Math.abs(row[16] + row[17] * T - 0.5 * 9.81 * T * T) < 1e-5);
  packDead(row, { ...d, z0: 0, vz: 0, roll: 0, leaf: null }, CELL, now);
  assert.ok(!keyLooks(row, { animal: 0, cause: 0, pose: 0, lengthM: 0, speed: 0, alpha: 0, draw: 0, since: 0, tree: false, flies: false, t1: 0 }).flies);
});
