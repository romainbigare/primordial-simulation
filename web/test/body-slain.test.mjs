// The members whose places the bodies of a tool's dead are asked of (body-slain.ts): a few, drawn from a herd of any size.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const drawn = new Function(`${['seed', 'body-slain'].map(plain).join('\n')}\nreturn drawn;`)();

test('the bodies are drawn from the vanished members, each once, at a cost that does not grow with the herd', () => {
  const spans = [{ sx: 0, sy: 0, first: 5, count: 3e8 }, { sx: 1, sy: 0, first: 0, count: 1e8 }], reserved = new Set();
  const a = drawn(spans, 64, 7, 2, false, reserved), b = drawn(spans, 64, 7, 2, false, reserved);
  const keys = [...a, ...b].map(v => `${v.sx}:${v.rank}`);
  assert.equal(keys.length, 128);
  assert.equal(new Set(keys).size, 128, 'a member is never asked twice');
  assert.ok(a.every(v => v.rank >= (v.sx ? 0 : 5)) && a.some(v => v.sx === 1) && a.some(v => v.sx === 0));
  assert.equal(drawn([{ sx: 0, sy: 0, first: 4, count: 3 }], 64, 7, 2, false, new Set()).length, 3, 'all of a small herd');
});

const slainBodies = new Function('YEAR_MONTHS', 'rowKey', 'indexOf', `const placeOf = (g, rank) => g.square + ':' + g.slot + ':' + rank;\n${['layout', 'seed', 'kills', 'body-types', 'body-slain'].map(plain).join('\n')}\nreturn slainBodies;`)(12, (...k) => k.join(':'), t => ({ cells: new Map(t.cells.map(c => [c.cell, c])) }));

/** A map of 8 squares in a row, a cell each, whose slot 0 held 40 members in groups of 20 and holds none now; the group of rank r stands at
 * r m east of its square's west edge. `asked` counts the groups made and the times the walk is read. */
function shower(cells) {
  const slots = cells.map(c => ({ sx: c, sy: 0, row: 0, top: { was: 40, is: 0 } }));
  const asked = { groups: 0, walks: 0 };
  const boxes = cells.map(c => ({ cell: c, west: c, east: c + 1, north: 0, south: 1 }));
  const frame = {
    map: { w: 8 }, readings: { now: { takers: { cells: boxes } } }, tops: () => ({ was: 40, is: 0 }),
    cell: c => ({ kills: [], rows: new Map([[`${c}:0:0`, 0]]) }), square: at => slots.filter(s => s.sx === at),
  };
  const timetable = {
    w: 8, cells: frame,
    groupOfRank: (s, rank) => {
      const from = rank - (rank % 20);
      asked.groups++;
      return { ranks: [from, from + 20], spec: { adultM: 2, youngM: 1 }, keyOf: r => ({ p0: [s.sx * 100 + r, 0], v: [0, 0], t0: 0, t1: 0, animal: 3 }) };
    },
  };
  const walk = { meta: () => ({ cell_m: 100, frames: [{ year: 1 }] }), walk: () => (asked.walks++, timetable), chases: { holds: () => false } };
  const ctx = { walk, impacts: [], fire: { arrival: () => null }, now: 5000, worldS: 0, sight: [0, 0, 8, 1] };
  return { ctx, asked, records: cells.map(c => ({ cell: c, group: 0, root: 0, members: 10, cause: 'crushed', lies: null })) };
}

test('bodies are made a member a step, the records nearest the middle of the view first, each group once, till the source is full', () => {
  const { ctx, asked, records } = shower([0, 4, 6]), made = [];
  const steps = slainBodies(ctx, 9, records, 15, bodies => made.push(...bodies));
  let n = 0;
  while (!steps.next().done) n++;
  // (All records read and their groups taken in the first step, then 22 members asked of each of the 2 records it takes to make 15 bodies.)
  assert.equal(n, 1 + 2 * 22);
  assert.equal(asked.walks, 1, 'the frame of takers is read once, when the steps are made');
  assert.ok(asked.groups <= 6, 'two groups a record, however many members are asked');
  assert.deepEqual(made.map(b => Math.floor(b.x / 100)), [...Array(10).fill(4), ...Array(5).fill(6)]);
  assert.ok(made.every(b => b.cause === 'crushed' && b.stroke === 9 && b.born === 5000 && b.len === 2 && b.ent === 3));
  assert.equal(new Set(made.map(b => b.x)).size, 15, 'each body where a member of its own stood');
});
