// Who a small tool kills (web/src/walk/walk-reach.ts, walk-holes.ts, walk-census.ts): the members drawn inside a shape are found, a member named dead is
// gone at once and the others stay, and the world's new count closes the hole with no birth drawn. Run after `npx tsc -p .`: `node --test test/walk-named.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain, walkOf, takersOf } from './kit.mjs';

const walk = walkOf(), { letGo, isLaid } = new Function(`${['layout', 'body-types'].map(plain).join('\n')}\nreturn { letGo, isLaid };`)();
const CELL_M = 2000, W = 8, T = 100, SQUARE = [2, 2], MEMBERS = 40, CELL = 0;
const table = (cells, before = null, now = T) => walk.timetableFor(new Uint8Array(8), before, cells, W, 8, 0, CELL_M, walk.OPEN_NAV, now);
/** The groups of the square the takers stand in, each with its census made at `T`. */
const groupsOf = tt => { const gs = tt.groupsIn(...SQUARE, true); gs.forEach(g => g.census.settle(T, 1, true)); return gs; };
const placeOf = (g, rank) => { const k = g.keyOf(rank, T), s = Math.min(Math.max(T, k.t0), k.t1) - k.t0; return [k.p0[0] + k.v[0] * s, k.p0[1] + k.v[1] * s]; };
const ranksOf = gs => gs.flatMap(g => Array.from({ length: g.census.shown }, (_, i) => g.ranks[0] + i));
const reach = (tt, gs, shape) => walk.victimsIn(shape, gs, tt.table, () => CELL, walk.chases, T);

test('a rounded rectangle holds the points within half its width of its axis, ends rounded', () => {
  const shape = { x: 100, y: 50, turn: 0, lengthM: 30, widthM: 10 };
  assert.ok(walk.inShape(shape, 100, 50) && walk.inShape(shape, 114, 51) && walk.inShape(shape, 86, 49), 'middle and inside the ends');
  assert.ok(!walk.inShape(shape, 100, 56) && !walk.inShape(shape, 116, 50), 'beside it and past its end');
  assert.ok(!walk.inShape(shape, 114.5, 54.5), 'the corner is rounded off');
  const turned = { ...shape, turn: Math.PI / 2 };
  assert.ok(walk.inShape(turned, 100, 64) && !walk.inShape(turned, 114, 50), 'turned clockwise toward south');
});

test('reach finds a member standing inside a shape and none outside it', () => {
  const tt = table(takersOf([2, 2, 3, 3], [[0, MEMBERS]])), gs = groupsOf(tt), at = placeOf(gs[0], gs[0].ranks[0] + 3);
  const small = { x: at[0], y: at[1], turn: 0, lengthM: 2, widthM: 1 };
  const found = reach(tt, gs, small);
  assert.ok(found.some(v => v.rank === gs[0].ranks[0] + 3), 'the member under it');
  assert.ok(found.length < ranksOf(gs).length, 'not every member');
  for (const v of found) assert.ok(walk.inShape(small, ...placeOf(gs.find(g => v.rank >= g.ranks[0] && v.rank < g.ranks[1]), v.rank)), 'each found stands inside');
  assert.equal(reach(tt, gs, { ...small, x: at[0] + 5000 }).length, 0, 'none outside');
  assert.deepEqual([found[0].cell, found[0].sx, found[0].sy, found[0].root], [CELL, ...SQUARE, 0], 'named as the core names them');
});

test('a member named dead is gone at once and the others stay; the world\'s new count closes the hole with no birth', () => {
  walk.frame.n = 1;
  const before = table(takersOf([2, 2, 3, 3], [[0, MEMBERS]])), gs = groupsOf(before), g = gs[0], hit = g.ranks[0] + 3;
  const all = ranksOf(gs), top = all[all.length - 1];
  const victims = reach(before, gs, { x: placeOf(g, hit)[0], y: placeOf(g, hit)[1], turn: 0, lengthM: 2, widthM: 1 });
  assert.ok(victims.some(v => v.rank === hit));
  const named = victims.filter(v => v.rank === hit);
  before.slay(named, T);
  for (const r of all) assert.equal(gs.find(o => r >= o.ranks[0] && r < o.ranks[1]).visible(r, T + 1), r !== hit, `rank ${r}`);
  assert.ok(gs.find(o => hit >= o.ranks[0] && hit < o.ranks[1]).visible(hit, T - 1), 'a body not yet named stands');
  // The frame of the world that carries the count of one member fewer.
  walk.frame.n = 2;
  const after = table(takersOf([2, 2, 3, 3], [[0, MEMBERS - 1]]), takersOf([2, 2, 3, 3], [[0, MEMBERS]]).cells, T + 1), gs2 = groupsOf(after);
  assert.equal(after.table.bySquare.get(2 * W + 2)[0].is, MEMBERS - 1);
  for (const r of ranksOf(gs2)) assert.equal(gs2.find(o => r >= o.ranks[0] && r < o.ranks[1]).visible(r, T + 1), r !== hit, `rank ${r} after`);
  assert.equal(ranksOf(gs2).length, all.length, 'the ranks are those before: the hole is counted in, not a birth');
  for (const o of gs2) for (let r = o.ranks[0]; r < o.ranks[0] + o.census.shown; r++) {
    const change = o.census.stateOf(r - o.ranks[0], T + 10).change;
    assert.ok([0, 7].includes(change), `no birth or death for rank ${r}: ${change}`); // Whole, or Gone (the hole)
  }
  assert.equal(gs2.find(o => top >= o.ranks[0] && top < o.ranks[1]).visible(top, T + 10), true, 'the top rank, which a plain drop would take, walks on');
});

test('members within a radius flee from a place with the chase\'s flee, and walk back to their timetable', () => {
  walk.frame.n = 3;
  const tt = table(takersOf([2, 2, 3, 3], [[0, MEMBERS]])), gs = groupsOf(tt), g = gs[0], rank = g.ranks[0], at = placeOf(g, rank), chases = new walk.Chases();
  const runners = [...walk.standing(gs, at, 3, chases, T)].map(r => ({ group: r.g, rank: r.rank, sprintMs: 8 }));
  assert.ok(runners.some(r => r.rank === rank), 'the member beside the place');
  chases.flee(runners, at, T, walk.OPEN_NAV);
  const key = chases.keyOf(g, rank, T + 3), far = (t) => { const k = chases.keyOf(g, rank, t) ?? g.keyOf(rank, t), s = Math.min(Math.max(t, k.t0), k.t1) - k.t0; return Math.hypot(k.p0[0] + k.v[0] * s - at[0], k.p0[1] + k.v[1] * s - at[1]); };
  assert.ok(key, 'a scene holds it');
  assert.ok(far(T + 4) > far(T) + 5, 'it runs away');
  assert.equal(chases.keyOf(g, rank, T + 200), null, 'then no scene holds it: its timetable does');
  chases.release(g, rank);
  assert.equal(chases.keyOf(g, rank, T + 3), null, 'a member named dead is in no scene');
});

test('the bodies a tool laid are kept as far as the records say members died, and let go for a group no record names', () => {
  const body = (stroke, id) => ({ id, stroke }), laid = (stroke, group, n) => Array.from({ length: n }, (_, k) => ({ body: body(stroke, `${group}:${k}`), cell: 7, group, root: 0 }));
  const all = [...laid(1, 0, 3), ...laid(1, 8, 2), ...laid(2, 0, 2)], rec = (group, members) => ({ cell: 7, group, root: 0, members, cause: 'broken', lies: null });
  assert.deepEqual(letGo(all, 1, [rec(0, 2), rec(8, 2)]).map(b => b.id), ['0:2'], 'the surplus of a group goes');
  assert.deepEqual(letGo(all, 1, [rec(0, 3)]).map(b => b.id), ['8:0', '8:1'], 'a group no record names goes');
  assert.deepEqual(letGo(all, 1, []).length, 5, 'a stroke where nothing died keeps none');
  assert.ok(isLaid(all, rec(8, 1)) && !isLaid(all, rec(1, 1)), 'records of groups laid for are told apart');
});
