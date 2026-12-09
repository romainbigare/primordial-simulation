// The walk's laws (web/src/walk/walk-group.ts): a body's place is a function of the real clock alone, and it never goes faster than
// its gait. Run after `npx tsc -p .` (`npm run build` deletes the compiled modules): `node --test test/walk.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { walkOf, takersOf } from './kit.mjs';

const walk = walkOf();
const CELL_M = 2000, W = 8, WALK_MS = 1.2;
const groupsOf = () => walk.herdsOf(walk.timetableFor(new Uint8Array(8), null, takersOf([2, 2, 4, 4], [[0, 50], [1, 7]], WALK_MS), W, 8, 0, CELL_M, walk.OPEN_NAV, 0), W, W);
const sample = (g, rank, from, to, every) => { const out = []; for (let t = from; t <= to; t += every) out.push([t, g.keyOf(rank, t)]); return out; };

test('a body never goes faster than its walk', () => {
  const herds = groupsOf();
  assert.ok(herds.length > 0);
  for (const { group: g } of herds) {
    for (const rank of [g.ranks[0], g.ranks[1] - 1]) {
      for (const [t, k] of sample(g, rank, 0, 20000, 137)) {
        assert.ok(Math.hypot(k.v[0], k.v[1]) <= WALK_MS * (1 + 1e-9), `speed ${Math.hypot(k.v[0], k.v[1])} at ${t} s`);
        assert.ok(k.t1 >= k.t0 && k.stride > 0);
      }
    }
  }
});

test('the keys of a moment are the same every time, and one key ends where the next begins', () => {
  const [a, b] = [groupsOf(), groupsOf()];
  assert.equal(a.length, b.length);
  for (let i = 0; i < a.length; i++) {
    for (const t of [3, 61.5, 1234, 99999]) assert.deepEqual(a[i].group.keyOf(a[i].group.ranks[0], t), b[i].group.keyOf(b[i].group.ranks[0], t));
  }
  const g = a[0].group, rank = g.ranks[0];
  let k = g.keyOf(rank, 0), jump = 0;
  for (let n = 0; n < 200 && k.t1 < 3000; n++) {
    const end = [k.p0[0] + k.v[0] * (k.t1 - k.t0), k.p0[1] + k.v[1] * (k.t1 - k.t0)];
    k = g.keyOf(rank, k.t1 + 1e-3);
    jump = Math.max(jump, Math.hypot(k.p0[0] - end[0], k.p0[1] - end[1]));
  }
  assert.ok(jump < 0.1, `a jump of ${jump} m`);
});

test('a new wall in the ground does not make a body jump', () => {
  const nav = { ...walk.OPEN_NAV, version: 1, wall: () => false };
  const herds = walk.herdsOf(walk.timetableFor(new Uint8Array(8), null, takersOf([2, 2, 4, 4], [[0, 50], [1, 7]], WALK_MS), W, 8, 0, CELL_M, nav, 0), W, W);
  const DT = 0.5, FORAGE = 1;
  let eras = 0;
  for (const d of herds) {
    const g = d.group, rank = g.ranks[0], [hx, hy] = [d.sx * CELL_M + d.home[0], d.sy * CELL_M + d.home[1]];
    let before = null, moved = 0;
    for (let t = 0; t < 260000; t += 61) {
      if (t >= 12000 && nav.version === 1 && walk.boutAt(g, t).activity === FORAGE) { nav.version = 2; nav.wall = (_b, x, y) => Math.hypot(x - hx, y - hy) > 20; }
      for (const at of [t, t + DT]) {
        const k = g.keyOf(rank, at), p = [k.p0[0] + k.v[0] * (at - k.t0), k.p0[1] + k.v[1] * (at - k.t0)];
        if (at === t) before = p; else moved = Math.max(moved, Math.hypot(p[0] - before[0], p[1] - before[1]) / DT);
      }
    }
    eras += g.eras.length - 1;
    assert.ok(moved <= WALK_MS * (1 + 1e-6) + 1e-6, `${moved} m/s`);
  }
  assert.ok(eras > 0, 'the wall never met a plan');
});

test('a group stays inside its home range, at every time', () => {
  for (const d of groupsOf()) {
    for (const [, k] of sample(d.group, d.group.ranks[0], 0, 30000, 211)) {
      const [hx, hy] = [d.sx * CELL_M + d.home[0], d.sy * CELL_M + d.home[1]], away = Math.hypot(k.p0[0] - hx, k.p0[1] - hy);
      assert.ok(away <= d.ways.range * 1.5 + 50, `${away} m from a home of range ${d.ways.range}`);
    }
  }
});
