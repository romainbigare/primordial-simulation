// The trails (web/src/walk/walk-trails.ts): where the animals' often-used ways go, over the walk's ground.
// Run after `npx tsc -p .`: `node --test test/walk-trails.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { navWorld, hare, deer, beatenShare, trailsOf, slotOf, groupAt } from './kit.mjs';

const { TrailPlan, TrailSolve, solveSquare, ROUNDS, trailInputs, PATH_SHOWS, TRAIL_SHOWS, pathLines } = trailsOf();
const SIDE = 2000;

/** The trails of square (0, 0) of `nav` for walkers of `body` at `homes`, run to the end. */
const build = (nav, body, homes, slot = slotOf(0, 18000)) => settle(nav, homes.map((h, i) => groupAt(0, h, body, i)), slot);
/** The groups of each slot of `groups`, each standing for one. */
const byRow = groups => s => ({ groups: groups.filter(g => g.slot === s.row), each: 1 });
/** The same for `groups`, planned and then settled as the book does. */
function settle(nav, groups, slot) {
  const plan = new TrailPlan(0, 0, SIDE, nav, byRow(groups), [slot]);
  for (let guard = 0; guard < 2000 && !plan.step(50); guard++);
  assert.ok(plan.input, 'the ways were planned');
  const solve = new TrailSolve(0, 0, SIDE, nav, plan.input);
  for (let guard = 0; guard < 2000 && !solve.step(50); guard++);
  assert.ok(solve.result, 'the trails were built');
  return { ...solve.result, input: plan.input };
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
  assert.ok(a.trails.length > 0 && a.lengthM > 0 && a.paths.length > 0);
  assert.ok(a.followShare > 0.05 && a.followShare <= 1, `a share of the walking follows a trail: ${a.followShare}`);
});

test('ways draw together: in cover the same walking is worn into fewer metres of trail than on bare ground', () => {
  const closed = build(forest(), deer, HOMES), open = build(navWorld(), deer, HOMES);
  assert.ok(closed.lengthM <= open.lengthM, `${closed.lengthM} against ${open.lengthM}`);
});

test('a trail never goes into liquid its walker cannot cross, and goes round where the river ends', () => {
  // A river along x = 1000 m from the north to y = 500 m, a wall to a hare: homes on both banks.
  const nav = navWorld(5, 64), result = build(nav, hare, [[600, 300], [1400, 300], [700, 1500]], slotOf(0, 18000));
  assert.ok(result.trails.length > 0 && result.paths.length > 0);
  for (const t of [...result.trails, ...result.paths]) for (let k = 0; k < t.points.length - 1; k++) {
    for (let s = 0; s <= 20; s++) {
      const f = s / 20, x = t.points[k][0] + (t.points[k + 1][0] - t.points[k][0]) * f, y = t.points[k][1] + (t.points[k + 1][1] - t.points[k][1]) * f;
      assert.equal(nav.wall(hare, x, y), false, `trail point ${x.toFixed(0)}, ${y.toFixed(0)} is in the river`);
    }
  }
});

test('a path as the lines draw it never crosses a wall, and the same ways give the same lines', () => {
  const nav = navWorld(5, 64), result = build(nav, hare, [[600, 300], [1400, 300], [700, 1500]], slotOf(0, 18000)), lines = pathLines(0, 0, result.paths);
  assert.ok(lines.length > 0);
  assert.deepEqual(lines, pathLines(0, 0, result.paths));
  for (const l of lines) for (let k = 0; k < l.points.length - 1; k++) for (let s = 0; s <= 20; s++) {
    const f = s / 20, x = l.points[k][0] + (l.points[k + 1][0] - l.points[k][0]) * f, y = l.points[k][1] + (l.points[k + 1][1] - l.points[k][1]) * f;
    assert.equal(nav.wall(hare, x, y), false, `path point ${x.toFixed(0)}, ${y.toFixed(0)} is in the river`);
  }
});

test('paths are the ways worn to a lower bar, each with the animal that walks it most', () => {
  const { trails, paths } = settle(forest(), [groupAt(0, [300, 300], deer, 0, 3), groupAt(0, [350, 1700], deer, 1, 3), groupAt(0, [1700, 1000], deer, 2, 5)], slotOf(0, 18000));
  assert.ok(PATH_SHOWS < TRAIL_SHOWS);
  assert.ok(trails.every(t => t.passes >= TRAIL_SHOWS) && paths.every(t => t.passes >= PATH_SHOWS));
  const length = list => list.reduce((s, t) => s + t.points.reduce((l, p, i) => (i ? l + Math.hypot(p[0] - t.points[i - 1][0], p[1] - t.points[i - 1][1]) : l), 0), 0);
  assert.ok(length(paths) >= length(trails), 'a path is at least where a trail is');
  assert.ok(paths.every(t => t.animal === 3 || t.animal === 5), `the animals of the paths: ${paths.map(t => t.animal)}`);
});

test('the worker settles a square as the page does, from a shot of the ground', () => {
  const nav = navWorld(5, 64), here = build(nav, hare, [[600, 300], [1400, 300], [700, 1500]]), { shot, tiles } = nav.shot(0, 0);
  const posted = structuredClone({ shot, input: here.input }), lies = new Map(shot.squares.map(([x, y], i) => [`${x}:${y}`, tiles[i]]));
  const { input, ...made } = here;
  assert.deepEqual(solveSquare(0, 0, SIDE, posted.shot, lies, posted.input), made);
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

test('a square\'s trails are built again for a change of its kinds, a doubling of its members or its ground, not for a month\'s few births and deaths', () => {
  const key = (...slots) => trailInputs(slots, 0);
  assert.equal(key(slotOf(0, 1000), slotOf(1, 40)), key(slotOf(1, 40), slotOf(0, 1000)), 'the order of the slots does not matter');
  assert.equal(key(slotOf(0, 1000)), key(slotOf(0, 1030)), 'a few members more');
  assert.notEqual(key(slotOf(0, 1000)), key(slotOf(0, 2000)), 'twice the members');
  assert.notEqual(key(slotOf(0, 1000)), key({ ...slotOf(0, 1000), walkMs: 2 }), 'a faster walk');
  assert.notEqual(key(slotOf(0, 1000)), trailInputs([slotOf(0, 1000)], 1), 'the ground changed');
  assert.notEqual(key(slotOf(0, 1000)), key(slotOf(0, 1000, { out: 64, outWay: [1, 0], into: 0, intoWay: [0, 0] })), 'the ways of the last years');
  assert.notEqual(key(slotOf(0, 1000)), key(slotOf(0, 1000), slotOf(1, 10)), 'a slot more');
});

test('the search finds the ways it found before it was made fast: one square, four slots, a hash of its lines', () => {
  const nav = navWorld(5, 256, 0, { under: () => 0.5 }), groups = [];
  const slots = [0, 1, 2, 3].map(r => ({ ...slotOf(r, 20000 / (r + 1), { out: 64, outWay: [1, 0], into: 64, intoWay: [0, 1] }), adultM: 1.5, walkMs: 1 }));
  let seed = 1;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const r of [0, 1, 2, 3]) for (let i = 0; i < 40; i++) groups.push(groupAt(r, [100 + rnd() * 1800, 100 + rnd() * 1800], r % 2 ? hare : deer, i, r));
  const plan = new TrailPlan(0, 0, SIDE, nav, byRow(groups), slots);
  while (!plan.step(50));
  const solve = new TrailSolve(0, 0, SIDE, nav, plan.input);
  while (!solve.step(50));
  assert.equal(createHash('sha1').update(JSON.stringify(solve.result)).digest('hex'), '2b352d54b4c897c9a65045a292eff0825c306e4a');
});
