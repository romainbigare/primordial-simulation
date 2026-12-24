// The way home from a scene (web/src/walk/walk-return.ts, walk-chases.ts): the animals a danger scares leave at once and no way is
// searched then; until their way home is laid they watch; no body ever goes faster than its gait, or steps into water too deep.
// Run after `npx tsc -p .`: `node --test test/walk-return.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { walkOf, takersOf, navWorld } from './kit.mjs';

const walk = walkOf();
const CELL_M = 2000, T = 1000, SPRINT = 9, WALK = 1.2, STEP_S = 0.25;
/** A frame with all the time in the world. */
const FREE = { open: () => true, charge: work => work() };

/** A herd of one square on `nav`, and the members within `radiusM` m of a place beside it, scared from there at `T`. */
function scared(nav, radiusM = 60) {
  const table = walk.timetableFor(null, takersOf([0, 0, 1, 1], [[0, 4000]], WALK), 1, 8, 0, CELL_M, nav, T);
  // (The herd whose middle is nearest the river of `navWorld`, x = 1000 m.)
  const groups = walk.groupsOf(table, 0, 0, 1, 1), g = groups.reduce((a, b) => (Math.abs(b.middleAt(T)[0] - 1000) < Math.abs(a.middleAt(T)[0] - 1000) ? b : a));
  g.census.settle(T, 5, false);
  const [x, y] = g.middleAt(T), from = [x - 6, y];
  const runners = [...walk.standing([g], from, radiusM, walk.chases, T)].map(r => ({ group: r.g, rank: r.rank, sprintMs: SPRINT }));
  return { g, from, runners, chases: new walk.Chases() };
}
const place = (chases, g, rank, t) => { const k = chases.keyOf(g, rank, t) ?? g.keyOf(rank, t), s = Math.min(Math.max(t, k.t0), k.t1) - k.t0; return [k.p0[0] + k.v[0] * s, k.p0[1] + k.v[1] * s]; };
/** Follow the runners from `T` for `seconds`, the ways home served from `serveFrom` on: the fastest step of any of them, and every place. */
function follow(scene, seconds, serveFrom = 0) {
  const { g, runners, chases } = scene, places = [], fastest = { v: 0 };
  let was = runners.map(r => place(chases, g, r.rank, T));
  for (let t = T + STEP_S; t < T + seconds; t += STEP_S) {
    if (t >= T + serveFrom) chases.serve(FREE, t);
    const now = runners.map(r => place(chases, g, r.rank, t));
    now.forEach((p, i) => { fastest.v = Math.max(fastest.v, Math.hypot(p[0] - was[i][0], p[1] - was[i][1]) / STEP_S); });
    was = now;
    places.push(...now);
  }
  return { fastest: fastest.v, places };
}

test('animals leave at once, and no way is searched in that moment', () => {
  let searches = 0;
  const nav = { ...walk.OPEN_NAV, path: (_b, a, b) => (searches++, [a, b]) };
  const scene = scared(nav);
  assert.ok(scene.runners.length >= 5, `${scene.runners.length} run`);
  searches = 0;
  scene.chases.flee(scene.runners, scene.from, T, nav);
  assert.equal(searches, 0);
  for (const r of scene.runners) {
    const k = scene.chases.keyOf(scene.g, r.rank, T + 1);
    assert.ok(Math.hypot(...k.v) > 1, 'it runs a second after the danger');
  }
});

test('a way home that is not ready leaves them watching: no body ever goes faster than its gait', () => {
  const scene = scared(walk.OPEN_NAV);
  scene.chases.flee(scene.runners, scene.from, T, walk.OPEN_NAV);
  // No frame has time for the way home until long after their watch is over.
  const watching = scene.runners.map(r => place(scene.chases, scene.g, r.rank, T + 80));
  scene.runners.forEach((r, i) => assert.deepEqual(place(scene.chases, scene.g, r.rank, T + 50), watching[i], 'it stands and watches'));
  const { fastest } = follow(scene, 900, 90);
  assert.ok(fastest <= SPRINT * (1 + 1e-6), `${fastest} m/s`);
  assert.equal(scene.chases.keyOf(scene.g, scene.runners[0].rank, T + 900), null, 'they are home');
});

test('no body of a flight or of its way home stands where the water is too deep for it', () => {
  // A river runs down the middle of the square, open at its foot.
  const nav = navWorld(400, 200), scene = scared(nav);
  scene.chases.flee(scene.runners, scene.from, T, nav);
  const { places, fastest } = follow(scene, 900);
  assert.ok(places.every(p => !nav.wall(scene.g.body, p[0], p[1])), 'every place is open');
  assert.ok(fastest <= SPRINT * (1 + 1e-6), `${fastest} m/s`);
});
