// The trails (web/src/walk/walk-trails.ts): where the animals' often-used ways go, over the walk's ground.
// Run after `npx tsc -p .`: `node --test test/walk-trails.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { navWorld, hare, deer, beatenShare, trailsOf, slotOf, groupAt } from './kit.mjs';

const { TrailBuild, ROUNDS, trailInputs } = trailsOf();
const SIDE = 2000;

/** The trails of square (0, 0) of `nav` for walkers of `body` at `homes`, run to the end. */
function build(nav, body, homes, slot = slotOf(0, 18000)) {
  const b = new TrailBuild(0, 0, SIDE, nav, homes.map((h, i) => groupAt(0, h, body, i)), [slot]);
  for (let guard = 0; guard < 2000 && !b.step(50); guard++);
  assert.ok(b.result, 'the trails were built');
  return b.result;
}
const HOMES = [[300, 300], [350, 1700], [1700, 1000]];
const forest = () => navWorld(0, 0, 0, { under: () => 0.8 });

test('a worn texel costs less than an unworn one under cover, and the same on bare ground', () => {
  const nav = forest();
  const cost = (under, wear) => nav.texelCost(deer, { h: 0, share: 1, canopy: 0, under, wear });
  assert.ok(cost(0.8, 400) < cost(0.8, 0));
  assert.ok(cost(0.8, 0) > 1 && cost(0.8, 1e6) < 1.0001);
  assert.equal(cost(0, 0), cost(0, 400));
  assert.ok(Math.abs(beatenShare(200) - (1 - Math.exp(-1))) < 1e-12);
});

test('trails are the same each time and the ways stop changing as the rounds go', () => {
  const a = build(forest(), deer, HOMES), b = build(forest(), deer, HOMES);
  assert.deepEqual(a, b);
  assert.equal(a.changed.length, ROUNDS);
  assert.equal(a.changed[0], 1);
  assert.ok(a.changed[ROUNDS - 1] <= a.changed[1] && a.changed[ROUNDS - 1] < 0.02, `the last round changes little: ${a.changed.map(c => c.toFixed(3))}`);
  assert.ok(a.trails.length > 0 && a.lengthM > 0);
  assert.ok(a.followShare > 0.05 && a.followShare <= 1, `a share of the walking follows a trail: ${a.followShare}`);
});

test('ways draw together: in cover the same walking is worn into fewer metres of trail than on bare ground', () => {
  const closed = build(forest(), deer, HOMES), open = build(navWorld(), deer, HOMES);
  assert.ok(closed.lengthM <= open.lengthM, `${closed.lengthM} against ${open.lengthM}`);
});

test('a trail never goes into liquid its walker cannot cross, and goes round where the river ends', () => {
  // A river along x = 1000 m from the north to y = 500 m, a wall to a hare: homes on both banks.
  const nav = navWorld(5, 64), result = build(nav, hare, [[600, 300], [1400, 300], [700, 1500]], slotOf(0, 18000));
  assert.ok(result.trails.length > 0);
  for (const t of result.trails) for (let k = 0; k < t.points.length - 1; k++) {
    for (let s = 0; s <= 20; s++) {
      const f = s / 20, x = t.points[k][0] + (t.points[k + 1][0] - t.points[k][0]) * f, y = t.points[k][1] + (t.points[k + 1][1] - t.points[k][1]) * f;
      assert.equal(nav.wall(hare, x, y), false, `trail point ${x.toFixed(0)}, ${y.toFixed(0)} is in the river`);
    }
  }
});

test('trails meet at the drinking places on a bank', () => {
  const nav = navWorld(5, 256, 0, { under: () => 0.8 }), result = build(nav, deer, [[800, 500], [1200, 1500], [900, 1000]]);
  assert.ok(result.atWater.length > 0, 'the river gives the square drinking places');
  assert.ok(result.atWater.some(arms => arms >= 1), `a trail reaches a bank: ${result.atWater}`);
});

test('a ridge with a pass: ways go through the pass', () => {
  // A ridge across x = 1000 m, too steep to walk (a cliff), with a gap at y = 1400 to 1600 m.
  const height = (x, y) => (Math.abs(x - 1000) < 20 && !(y > 1400 && y < 1600) ? 400 : 0);
  const nav = navWorld(0, 0, 0, { height }), result = build(nav, deer, [[400, 300], [1600, 300], [500, 1000]]);
  for (const t of result.trails) for (let k = 0; k < t.points.length - 1; k++) {
    const [a, b] = [t.points[k], t.points[k + 1]];
    if ((a[0] - 1000) * (b[0] - 1000) < 0) assert.ok(a[1] > 1380 && a[1] < 1620, `a trail crosses the ridge at y = ${a[1]}`);
  }
});

test('a square\'s trails are built again for a change of its kinds or a doubling of its members, not for a month\'s few births and deaths', () => {
  const key = (...slots) => trailInputs(slots);
  assert.equal(key(slotOf(0, 1000), slotOf(1, 40)), key(slotOf(1, 40), slotOf(0, 1000)), 'the order of the slots does not matter');
  assert.equal(key(slotOf(0, 1000)), key(slotOf(0, 1030)), 'a few members more');
  assert.notEqual(key(slotOf(0, 1000)), key(slotOf(0, 2000)), 'twice the members');
  assert.notEqual(key(slotOf(0, 1000)), key({ ...slotOf(0, 1000), walkMs: 2 }), 'a faster walk');
  assert.notEqual(key(slotOf(0, 1000)), key(slotOf(0, 1000), slotOf(1, 10)), 'a slot more');
});
