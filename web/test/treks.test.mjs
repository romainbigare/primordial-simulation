// The ways over the land (web/src/way-route.ts) and the treks of fast play that walk them (web/src/treks.ts). Run after `npx tsc -p .`:
// `node --test test/treks.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ANIMALS, plain, takersOf } from './kit.mjs';

const MODULES = ['layout', 'data', 'fields', 'earth', 'map-camera', 'live-lod', 'animal-form', 'kills', 'walk/walk-types', 'seed', 'walk/walk-budget', 'walk/walk-kinds', 'herds', 'herd-places', 'walk/walk-nav-law', 'walk/walk-search',
  'known-cells', 'live-time', 'live-rows', 'row-sync', 'line-list', 'sign-list', 'herd-colours', 'way-route', 'treks'];
const kit = new Function('ANIMALS', `${MODULES.map(plain).join('\n')}\nreturn { WayRouter, round, Treks, TREKS_MOST, trekSpeed, cellPoint, SIGN_FADE_S, TREK_FADE_S, LINE_TREK, SIGN_RIDER, REAL_WRAP_S };`)(ANIMALS);
const CELL_M = 2000, W = 6;

/** A ground of `W` squares a side: level but for `wall(x, y)` (m), where liquid stands, and `height(x, y)`. */
const groundOf = (wall = () => false, height = () => 0) => ({ w: W, h: W, cellM: CELL_M, at: (x, y) => ({ h: height(x, y), liquid: wall(x, y) ? 5 : 0 }) });
const lengthOf = p => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);

test('corner cutting keeps the ends, takes a quarter of each segment and never follows the corner', () => {
  const p = [[0, 0], [8, 0], [8, 8]];
  assert.deepEqual(kit.round(p, 1), [[0, 0], [6, 0], [8, 2], [8, 8]]);
  const two = kit.round(p, 2);
  assert.deepEqual([two[0], two[two.length - 1]], [[0, 0], [8, 8]]);
  assert.ok(two.every(([x, y]) => !(x === 8 && y === 0)), 'the corner itself is cut off');
  assert.deepEqual(kit.round([[0, 0], [1, 1]]), [[0, 0], [1, 1]]);
});

test('a way joins its two places over dry ground, winds a little on even ground and is the same each time', () => {
  const router = new kit.WayRouter(groundOf()), a = [1000, 1000], b = [9000, 7000];
  const way = router.route(a, b), straight = Math.hypot(b[0] - a[0], b[1] - a[1]);
  assert.deepEqual([way[0], way[way.length - 1]], [a, b]);
  assert.ok(way.length > 8, 'a way of many points');
  assert.ok(lengthOf(way) > straight && lengthOf(way) < 1.6 * straight, `${lengthOf(way)} m for ${straight} m straight`);
  assert.deepEqual(new kit.WayRouter(groundOf()).route(a, b), way);
});

test('a way goes around standing liquid, and there is none where the liquid parts the two places', () => {
  // A lake across the map from the north edge to 7 km south, 2 km wide.
  const lake = (x, y) => x > 5000 && x < 7000 && y < 7000, a = [1000, 1000], b = [11000, 1000];
  const way = new kit.WayRouter(groundOf(lake)).route(a, b);
  assert.ok(way.every(([x, y]) => !lake(x, y)), 'no point in the lake');
  assert.ok(Math.max(...way.map(p => p[1])) > 7000, 'around its south end');
  assert.equal(new kit.WayRouter(groundOf((x, y) => x > 5000 && x < 7000)).route(a, b), null);
});

test('a way keeps off steep ground where even ground is near', () => {
  // A ridge 400 m high across the way, with a pass 1 km wide at y = 9 km.
  const ridge = (x, y) => (Math.abs(y - 9000) < 500 ? 0 : 400 * Math.max(1 - Math.abs(x - 6000) / 800, 0));
  const way = new kit.WayRouter(groundOf(() => false, ridge)).route([1000, 6000], [11000, 6000]);
  assert.ok(Math.max(...way.map(([x, y]) => ridge(x, y))) < 100, 'through the pass');
});

/** Takers of two cells, squares (0, 0) and (4, 3), a slot each, and a lot of `members` from the first to the second. */
function moved(members = 40) {
  const t = takersOf([0, 0, 1, 1], [[0, 100]]);
  t.cells.push({ ...takersOf([4, 3, 5, 4], [[0, 100]]).cells[0], cell: 1 });
  t.flows = [{ from: 0, fromSlot: 0, to: 1, toSlot: 0, members }];
  return t;
}
const tiles = (wall = () => false) => ({ liquidVersion: 0, coarseAt: (x, y) => ({ h: 0, liquid: wall(x, y) ? 5 : 0 }) });
const MAP = { w: W, h: W, cellM: CELL_M };

/** Where the rider of `legs` stands at real time `s` (m), by the legs as the card walks them: the leg that holds `s` (the last holds it for good); none before the first. */
const riderAt = (legs, s) => {
  const leg = legs.find(l => s >= l.t0 && (l.last || s < l.t0 + l.secs));
  if (!leg) return null;
  const t = Math.min(s - leg.t0, leg.secs);
  return [leg.x + leg.vx * t, leg.y + leg.vy * t];
};

test('a lot that lands in another cell sets out as a trek at a faster gear: a line from the one herd\'s place to the other\'s, and a rider whose legs walk it', () => {
  const put = [], ridden = [], treks = new kit.Treks(lines => put.push(lines), legs => ridden.push(legs), () => {}), world = {}, takers = moved();
  treks.set(world, MAP, takersOf([0, 0, 1, 1], [[0, 100]]), tiles(), null, false, 1000);
  assert.equal(put.length, 0, 'no lot, no trek');
  treks.set(world, MAP, takers, tiles(), null, true, 5000);
  assert.equal(put.length, 1);
  assert.equal(ridden.length, 1);
  const [line] = put[0], legs = ridden[0], place = c => { const p = kit.cellPoint(c, 0, null, W, CELL_M); return [p.at[0] * CELL_M + p.home[0], p.at[1] * CELL_M + p.home[1]]; };
  assert.equal(line.kind, kit.LINE_TREK);
  assert.equal(line.startS, 5);
  assert.deepEqual([line.points[0], line.points[line.points.length - 1]], [place(takers.cells[0]), place(takers.cells[1])]);
  // The legs follow the line leg by leg, the last is marked, and they all go where the trek ends.
  assert.equal(legs.length, line.points.length - 1);
  assert.deepEqual(legs.map(l => l.last), legs.map((_, i) => i === legs.length - 1));
  assert.equal(new Set(legs.map(l => l.id)).size, legs.length);
  // The rider is at the start as the trek sets out, and moves along the line at the treks' speed, never by more than its speed allows.
  const at = s => riderAt(legs, s), near = (p, q, m) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= m;
  assert.ok(near(at(5), line.points[0], 0.01));
  const speed = kit.trekSpeed(CELL_M), walkS = lengthOf(line.points) / speed;
  for (let s = 5, was = at(5); s < 5 + walkS; s += 0.1) { const now = at(s + 0.1); assert.ok(near(now, was, speed * 0.1 + 0.01), `a jump at ${s}`); was = now; }
  assert.ok(near(at(5 + walkS + 10), line.points[line.points.length - 1], 1));
  assert.equal(at(4), null, 'before it sets out, no leg holds it');
  // It is of its animal, comes in from the time the trek set out, and goes where it arrives; the line stays till it has faded.
  assert.ok(legs.every(l => l.animal === legs[0].animal && l.start === 5));
  assert.ok(legs.every(l => Math.abs(l.gone - (5 + walkS)) < 1e-6));
  treks.set(world, MAP, { ...takers, flows: [] }, tiles(), null, true, 5000 + 1000 * (walkS + kit.TREK_FADE_S) + 1);
  assert.deepEqual(put[put.length - 1], []);
  assert.deepEqual(ridden[ridden.length - 1], []);
});

test('the lots that follow between two cells join the trek that walks; no trek at real time, nor across liquid', () => {
  const put = [], treks = new kit.Treks(lines => put.push(lines), () => {}, () => {}), world = {};
  treks.set(world, MAP, moved(), tiles(), null, true, 0);
  treks.set(world, MAP, moved(), tiles(), null, true, 500);
  assert.equal(put.length, 1, 'the second lot joins the first trek');
  const slow = new kit.Treks(lines => put.push(lines), () => {}, () => {});
  slow.set(world, MAP, moved(), tiles(), null, false, 0);
  slow.set(world, MAP, moved(), tiles((x) => x > 5000 && x < 7000), null, true, 100);
  assert.equal(put.length, 1, 'no trek at real time, none across the liquid');
});

test('the treks stop when play is not fast: their lines are let go and their riders fade from then', () => {
  const put = [], ridden = [], treks = new kit.Treks(lines => put.push(lines), legs => ridden.push(legs), () => {});
  treks.set({}, MAP, moved(), tiles(), null, true, 0);
  treks.stop(1000); treks.stop(1200);
  assert.deepEqual(put.map(p => p.length), [1, 0]);
  assert.equal(ridden.length, 2);
  assert.ok(ridden[1].length > 0 && ridden[1].every(l => l.gone === 1), 'the riders go from the time the treks stopped');
  treks.set({}, MAP, { ...moved(), flows: [] }, tiles(), null, true, 3000);
  assert.deepEqual(ridden[ridden.length - 1], [], 'at the next frame of the world they are dropped');
});
