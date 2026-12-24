// Which groups of the walk exist (web/src/walk/walk-timetable.ts `look`): those whose animals can be in view, and never many more
// than can be drawn. Run after `npx tsc -p .`: `node --test test/walk-window.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { walkOf, takersOf } from './kit.mjs';

const walk = walkOf();
const CELL_M = 2000, W = 8, MOST = 4096;
/** One square of small animals that live alone, `n` of them. */
const small = n => {
  const takers = takersOf([0, 0, 1, 1], [[0, n]], 0.4);
  Object.assign(takers.cells[0].slots[0], { adultKg: 0.2, roamM: 18 });
  return takers;
};
// (Each on a walk of its own, so two tables of the same takers are two.)
const table = (takers, nav = walk.OPEN_NAV, before = null, of = walkOf()) => of.timetableFor(before, takers, W, 8, 0, CELL_M, nav, 100);
const view = (x, y, w = 120, h = 200) => [x, y, x + w, y + h];
const inside = ([w, n, e, s]) => g => g.home[0] >= w && g.home[0] <= e && g.home[1] >= n && g.home[1] <= s;
const keys = groups => groups.map(g => `${g.spec.index}:${g.home[0]}:${g.home[1]}`).sort();

test('the groups a view looks at have the homes a full enumeration gives them, those that jump from wet ground too', () => {
  const nav = { ...walk.OPEN_NAV, wall: (_b, x) => x % 100 < 40 }, n = 40000, t = table(small(n), nav), [slot] = t.cells.square(0);
  const box = view(400, 700, 200, 300), found = new Map(t.look(box, 0, Infinity, Infinity).map(g => [g.spec.index, g.home]));
  let all = 0, jumped = 0;
  for (let k = 0; k < n; k++) {
    for (let j = 0; j < walk.HOME_TRIES; j++) {
      const p = walk.homeTry(slot, k, j, CELL_M);
      if (nav.wall(null, ...p)) continue;
      if (inside(box)({ home: p })) { assert.deepEqual(found.get(k), p, `group ${k}`); all++; jumped += j > 0; }
      else if (found.has(k)) assert.deepEqual(found.get(k), p, `group ${k}`);
      break;
    }
  }
  assert.ok(all > 300 && jumped > 50, `${all} groups in the view, ${jumped} from a later try`);
  assert.ok([...found.values()].every(p => !nav.wall(null, ...p)));
});

test('a slot of a million members makes only the groups of the view\'s window, about as many in view as can be drawn', () => {
  const t = table(small(1e6)), box = view(900, 900);
  const groups = t.look(box, 0, MOST, 16), seen = groups.filter(inside(box)).length;
  assert.ok(Math.abs(seen - MOST) < MOST * 0.15, `${seen} in view`);
  assert.ok(groups.length === t.held && groups.length < 5 * MOST, `${groups.length} held`);
});

test('the groups stay the same objects as the view pans, and those found by a pan or a zoom are those a first look finds', () => {
  const t = table(small(1e6)), from = view(900, 900);
  const first = new Set(t.look(from, 0, MOST, 16));
  for (const box of [view(960, 930), view(1100, 900), view(1105, 905, 90, 150), view(1100, 900, 200, 330)]) {
    const found = t.look(box, 0, MOST, 16);
    assert.deepEqual(keys(found), keys(table(small(1e6)).look(box, 0, MOST, 16)));
  }
  const back = t.look(from, 0, MOST, 16);
  const near = view(940, 960, 40, 60), was = [...first].filter(inside(near)), zoomed = t.look(near, 0, MOST, 16);
  // (Zooming in adds groups; every one seen before is still there.)
  assert.ok(was.length > 0 && zoomed.filter(inside(near)).length > was.length);
  assert.ok(was.every(g => zoomed.some(h => h.spec.index === g.spec.index && h.home[0] === g.home[0])));
  assert.ok(back.length > 0);
  const t2 = table(small(1e6)), a = t2.look(from, 0, MOST, 16), b = new Set(t2.look(view(960, 930), 0, MOST, 16));
  const both = a.filter(inside(view(960, 930, 60, 170)));
  assert.ok(both.length > 100 && both.every(g => b.has(g)));
});

test('a group that stays in view goes on as the same object through the world\'s next frame', () => {
  const on = walkOf(), tables = new on.Timetables(), of = (before, n) => tables.of(on.cellsFor(before, small(n), W, 8, 0, CELL_M), walk.OPEN_NAV, 100);
  const box = view(900, 900), one = of(null, 100000), groups = new Set(one.look(box, 0, MOST, 16));
  const two = of(small(100000).cells, 101000), after = two.look(box, 0, MOST, 16);
  assert.equal(two, one, 'one timetable follows the world');
  const kept = after.filter(g => groups.has(g)).length;
  assert.ok(kept > 0.95 * groups.size, `${kept} of ${groups.size}`);
});

test('a slot whose animals are too short to be drawn gives no group, and gives them once the view is near enough', () => {
  const t = table(small(1000)), box = view(0, 0, CELL_M, CELL_M);
  assert.equal(t.look(box, 100, MOST, 16).length, 0);
  assert.equal(t.look(box, 0.01, MOST, 16).length, 1000);
});
