// The gait of a walking body (web/src/walk/walk-gait.ts): the stride law, a forager's whole strides and its mean speed. Run after
// `npx tsc -p .` (`npm run build` deletes the compiled modules): `node --test test/walk-gait.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { walkOf, takersOf } from './kit.mjs';

const walk = walkOf();
const CELL_M = 2000, W = 8, WALK_MS = 1.2, FORAGE = 1, LEG_S = 180;
const groups = () => walk.herdsOf(walk.timetableFor(null, takersOf([2, 2, 4, 4], [[0, 50]], WALK_MS), W, 8, 0, CELL_M, walk.OPEN_NAV, 0), W, W);
const placeAt = (k, t) => { const s = Math.min(Math.max(t, k.t0), k.t1) - k.t0; return [k.p0[0] + k.v[0] * s, k.p0[1] + k.v[1] * s]; };
/** The start of the second leg of the first forage the group plans in its first days, and the plan. */
const forageOf = g => {
  for (let t = 0; t < 4 * 86400; t += 600) {
    const p = g.planAt(t);
    if (p.main.activity === FORAGE && p.main.track.headings.length > 2) return { plan: p, from: p.start + p.main.trackLocal + LEG_S };
  }
  assert.fail('no forage planned');
};

test('the stride follows the hip and the speed (Alexander and Jayes 1983)', () => {
  const g = walk.GRAVITY, h = 1.5, v = 1.5;
  assert.ok(Math.abs(walk.strideM(h, v) - 2.3 * h * Math.pow((v * v) / (g * h), 0.3)) < 1e-12);
  assert.ok(Math.abs(walk.strideM(2 * h, 2 * v ** 1) / walk.strideM(h, v) - 2 * Math.pow(2, 0.3)) < 1e-9, 'twice the hip, twice the speed: twice the stride, and the speed over the hip root');
  assert.ok(walk.strideM(h, 2 * v) > walk.strideM(h, v) && walk.strideM(2 * h, v) > walk.strideM(h, v));
  const whole = walk.wholeStrideM(10, h, v);
  assert.ok(Math.abs(10 / whole - Math.round(10 / whole)) < 1e-9 && Math.abs(whole / walk.strideM(h, v) - 1) < 0.5);
});

test('a step starts at phase 0 and ends on a whole stride, at least at a slow walk', () => {
  let steps = 0;
  for (const { group: g } of groups()) {
    for (const rank of [g.ranks[0], g.ranks[1] - 1]) {
      const { from } = forageOf(g);
      for (let t = from; t < from + LEG_S; t += 3) {
        const k = g.keyOf(rank, t);
        if (k.pose !== 2 || k.t1 <= k.t0) continue;
        const strides = (Math.hypot(k.v[0], k.v[1]) * (k.t1 - k.t0)) / k.stride;
        assert.ok(Math.abs(strides - Math.round(strides)) < 1e-6 && strides >= 1 - 1e-6, `${strides} strides`);
        assert.equal(k.phase0, 0);
        assert.ok(Math.hypot(k.v[0], k.v[1]) >= walk.slowWalkMs(WALK_MS) * (1 - 1e-9), 'a step is no slower than a slow walk');
        steps++;
      }
    }
  }
  assert.ok(steps > 0, 'no step sampled');
});

test('the group creeps at the core\'s forage speed, and a member\'s own way is about as long', () => {
  for (const { group: g } of groups()) {
    for (const rank of [g.ranks[0], g.ranks[1] - 1]) {
      const { from } = forageOf(g);
      let path = 0, was = placeAt(g.keyOf(rank, from), from);
      const middle = g.middleAt(from), end = g.middleAt(from + LEG_S);
      assert.ok(Math.abs(Math.hypot(end[0] - middle[0], end[1] - middle[1]) / LEG_S - 0.1 * WALK_MS) < 1e-3 * WALK_MS, 'the group goes straight at the forage speed');
      for (let t = from + 0.25; t <= from + LEG_S + 1e-9; t += 0.25) {
        const at = placeAt(g.keyOf(rank, t), t);
        path += Math.hypot(at[0] - was[0], at[1] - was[1]);
        was = at;
      }
      assert.ok(path / LEG_S > 0.07 * WALK_MS && path / LEG_S < 0.15 * WALK_MS, `${path / LEG_S} m/s`);
    }
  }
});
