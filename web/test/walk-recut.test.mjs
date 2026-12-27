// The walk over cells that are cut or put back (web/src/herds.ts `recut`): what it keeps by cell goes over to the cells now, so
// the animals away from the cut walk on as they were, and the dead stay dead. Run after `npx tsc -p .`:
// `node --test test/walk-recut.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain, walkOf, takersOf } from './kit.mjs';

const walk = walkOf(), CELL_M = 2000, W = 8, T = 100;
const SHAPE = { w: W, h: W, cellM: CELL_M, slots: 8 };
const { recut } = walk;
const slainBodies = new Function('YEAR_MONTHS', 'rowKey', 'indexOf', `const placeOf = (g, rank) => g.square + ':' + rank;\n${['layout', 'seed', 'kills', 'body-types', 'body-slain'].map(plain).join('\n')}\nreturn slainBodies;`)(12, walk.rowKey, walk.indexOf);
/** The cell of each square of a map of 8 x 8 whose cells are the rectangles `boxes` (the rest: cell 0 up). */
const squaresOf = boxes => {
  const of = new Uint32Array(W * W).fill(boxes.length);
  boxes.forEach(([w, n, e, s], c) => { for (let y = n; y < s; y++) for (let x = w; x < e; x++) of[y * W + x] = c; });
  return of;
};
const listOf = (boxes, counts) => ({ cells: boxes.map((box, c) => ({ ...takersOf(box, [[0, counts[c]]]).cells[0], cell: c, slots: takersOf(box, [[0, counts[c]]]).cells[0].slots.map(s => ({ ...s, cell: c })) })), flows: [], kills: [] });

// The first cell is cut into four; the second is far from it and changes only its number.
const WHOLE = [[0, 0, 4, 4], [4, 4, 6, 6]], CUT = [[0, 0, 2, 2], [2, 0, 4, 2], [0, 2, 2, 4], [2, 2, 4, 4], [4, 4, 6, 6]];
const FAR = [0, 1, 2, 3].map(i => [4 + (i % 2), 4 + (i >> 1)]), NEAR = [1, 1];

const world = () => {
  const store = new walk.CellStore(), timetables = new walk.Timetables();
  const frame = list => timetables.of(store.take(list, 0, SHAPE, new walk.WayIndex(() => null), 0), walk.OPEN_NAV, T);
  const table = frame(listOf(WHOLE, [160, 80]));
  const groups = ([x, y]) => { const gs = walk.groupsOf(table, x, y).filter(g => g.spec.sx === x && g.spec.sy === y); gs.forEach(g => { g.census.settle(T, 1, true); g.settle(T); }); return gs; };
  const recutTo = () => {
    store.recut(recut(squaresOf(WHOLE), squaresOf(CUT), W));
    return timetables.of(store.latest, walk.OPEN_NAV, T);
  };
  return { store, table, groups, recutTo, frame };
};
const places = (gs, t) => gs.flatMap(g => Array.from({ length: g.census.shown }, (_, i) => { const k = g.keyOf(g.ranks[0] + i, t), s = Math.min(Math.max(t, k.t0), k.t1) - k.t0; return [k.p0[0] + k.v[0] * s, k.p0[1] + k.v[1] * s]; }));

test('a cut elsewhere leaves every group its object and its animals their places', () => {
  const { table, groups, recutTo } = world();
  const far = () => FAR.map(([x, y]) => walk.groupsOf(table, 4, 4, 6, 6).filter(g => g.spec.sx === x && g.spec.sy === y));
  const before = far();
  before.flat().forEach(g => { g.census.settle(T, 1, true); g.settle(T); });
  const at = before.map(gs => places(gs, T + 5));
  assert.ok(at.flat().length > 0);
  const after = recutTo();
  assert.equal(after, table, 'one timetable');
  far().forEach((gs, i) => {
    assert.equal(gs.length, before[i].length);
    gs.forEach((g, k) => assert.equal(g, before[i][k], 'the same group'));
    assert.deepEqual(places(gs, T + 5), at[i]);
  });
});

test('the cells of a cut hold in each square what it held, and a member named dead stays dead', () => {
  const { store, table, groups, recutTo, frame } = world();
  const g = groups(NEAR)[0], hit = g.ranks[0] + 1, held = table.cells.square(NEAR[1] * W + NEAR[0])[0].is;
  table.slay([{ cell: 0, group: 0, root: 0, rank: hit, sx: NEAR[0], sy: NEAR[1] }], T, 1);
  assert.equal(g.visible(hit, T + 1), false);
  recutTo();
  const slot = store.latest.square(NEAR[1] * W + NEAR[0])[0];
  assert.deepEqual([slot.cell, slot.is, slot.was], [0, held, held]);
  const same = groups(NEAR)[0];
  assert.equal(same, g, 'the group walks on');
  assert.equal(same.visible(hit, T + 1), false, 'still dead');
  // The list the world sends after the cut: the part holds what its squares held, less one.
  const counts = CUT.map((_, c) => (c < 4 ? 40 : 80));
  const next = frame(listOf(CUT, [39, ...counts.slice(1)]));
  assert.equal(store.holes.of(0, 0, 0).length, 1, 'the hole went over to the part');
  assert.deepEqual(next.cells.tops(0, 0, 0), { was: 40, is: 40 });
});

test('a blow that cuts and kills makes bodies in the part, where the members stood', () => {
  const { store, recutTo, frame } = world();
  recutTo();
  const table = frame(listOf(CUT, [25, 40, 40, 40, 80]));
  assert.deepEqual(store.latest.tops(0, 0, 0), { was: 40, is: 25 });
  const ctx = {
    walk: { meta: () => ({ w: W, cell_m: CELL_M, frames: [{ year: 0 }] }), walk: () => table, chases: { holds: () => false } },
    impacts: [], fire: { arrival: () => null }, now: T * 1000, worldS: 0, sight: [0, 0, W, W],
  };
  const made = [], steps = slainBodies(ctx, 1, [{ cell: 0, group: 0, root: 0, members: 15, cause: 'crushed', lies: null }], 99, bodies => made.push(...bodies));
  while (!steps.next().done);
  assert.equal(made.length, 15);
});
