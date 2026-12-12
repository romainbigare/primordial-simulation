// Where the page marks herds (web/src/herd-places.ts) is where the GPU draws them: the groups of the walk's timetable, read at the real
// time asked. Run after `npx tsc -p .` (`npm run build` deletes the compiled modules): `node --test test/herd-places.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { walkOf, takersOf } from './kit.mjs';

const walk = walkOf();
const CELL_M = 2000, W = 8;
const table = (takers, now = 100) => walk.timetableFor(new Uint8Array(8), null, takers, W, 8, 0, CELL_M, walk.OPEN_NAV, now);

test('every member stands in some herd, and a herd keeps to its square at any real time', () => {
  const herds = walk.herdsOf(table(takersOf([2, 3, 4, 4], [[0, 900], [3, 40]])), W, W);
  assert.equal(herds.reduce((a, d) => a + d.members, 0), 940);
  assert.ok(herds.every(d => d.sx >= 2 && d.sx < 4 && d.sy === 3));
  for (const d of herds) {
    for (const ms of [0, 5e6, 9e8]) {
      const [x, y] = walk.herdAt(d, ms);
      assert.ok(x >= d.sx * CELL_M && x <= (d.sx + 1) * CELL_M && y >= d.sy * CELL_M && y <= (d.sy + 1) * CELL_M);
    }
  }
});

// A square out of sight is marked by its slots, never by making its groups: its marks still hold every member, on dry ground of
// the square.
test('the marks of a square whose groups are not made hold its members without making them, on dry ground', () => {
  const t = table(takersOf([2, 3, 4, 4], [[0, 900], [3, 40]]));
  const dry = (x, y) => x % CELL_M < CELL_M / 4;
  const marks = [2, 3].flatMap(sx => walk.marksOfSquare(t, sx, 3, (x, y) => (dry(x, y) ? null : { h: 0, twi: 0, liquid: 1, ponded: true }), false));
  assert.equal(marks.reduce((a, d) => a + d.members, 0), 940);
  assert.ok(marks.every(d => d.group === null && dry(...walk.herdAt(d, 0, CELL_M)) && walk.herdAt(d, 0, CELL_M).every((v, i) => Math.floor(v / CELL_M) === [d.sx, d.sy][i])));
  assert.ok([2, 3].every(sx => t.madeDownTo(sx, 3) === Infinity));
});

// A square in sight has its groups made on its ground only down to the bodies the view draws (creatures.ts): its marks are those
// groups (with those kept from the table before), and its slots' marks for the members in none of them, of the animals shorter than
// that, so they still hold every member, whatever the view made.
test('the marks of a square whose groups are made down to a body length hold its members: groups above it, slots below it', () => {
  for (const least of [0, 1.2, 100]) {
    const t = table(takersOf([2, 3, 4, 4], [[0, 900], [3, 40]]));
    for (const sx of [2, 3]) t.groupsIn(sx, 3, true, least);
    const marks = [2, 3].flatMap(sx => walk.marksOfSquare(t, sx, 3, () => null, false));
    assert.equal(marks.reduce((a, d) => a + d.members, 0), 940, `least ${least}`);
    assert.ok(marks.every(d => d.group !== null || d.length < least), `least ${least}`);
    assert.ok([2, 3].every(sx => t.madeDownTo(sx, 3) === least));
  }
});

// The signs cut animal k's icon from the sheet at k times its side (shaders/signs.wgsl `icon_alpha`): the sheet holds one icon for each
// animal baked, in the baked order, or each animal from a missing one on is drawn as another's.
test('the icons sheet holds one icon for each animal baked', () => {
  const baked = JSON.parse(readFileSync(new URL('../textures/animals.json', import.meta.url), 'utf8')).entries.length;
  const sheet = readFileSync(new URL('../textures/animal-icons.png', import.meta.url));
  const [width, height] = [sheet.readUInt32BE(16), sheet.readUInt32BE(20)];
  assert.equal(width, baked * height);
});

// A herd is one animal: each is drawn as one of its slot's two, and the herds of a slot hold the first in about the share the pick gives.
test('a herd is drawn as one animal of its slot\'s two, in the share the pick gives across its herds', () => {
  const takers = takersOf([0, 0, 8, 8], [[0, 400000]]), s = takers.cells[0].slots[0];
  const pick = walk.pickOfSlot(s);
  const herds = walk.herdsOf(table(takers), W, W);
  assert.ok(herds.length >= 20);
  assert.ok(herds.every(d => d.animal === pick.first || d.animal === pick.second));
  const share = herds.filter(d => d.animal === pick.first).length / herds.length;
  if (pick.first !== pick.second) assert.ok(Math.abs(share - pick.share) < 0.15, `${share} against ${pick.share}`);
});

// The first herds of a frame need the takers alone: each member in a herd, in the cell, on a square no standing liquid covers, at a place
// the cell and its slot seed (so it is the same at every frame).
test('the herds of the takers alone hold every member, in their cell, on dry squares, at the same places each time', () => {
  const takers = takersOf([2, 3, 4, 5], [[0, 900], [3, 40]]), wet = new Uint8Array(W * W);
  for (let i = 0; i < W * W; i++) wet[i] = i % W === 2 ? 1 : 0;
  const herds = walk.coarseHerds(takers.cells, wet, W, CELL_M);
  assert.equal(herds.reduce((a, d) => a + d.members, 0), 940);
  assert.ok(herds.every(d => d.group === null && d.sx >= 2 && d.sx < 4 && d.sy >= 3 && d.sy < 5 && !wet[d.sy * W + d.sx] && d.home.every(v => v >= 0 && v < CELL_M)));
  assert.deepEqual(walk.coarseHerds(takers.cells, wet, W, CELL_M).map(d => [d.sx, d.sy, ...d.home]), herds.map(d => [d.sx, d.sy, ...d.home]));
});

// Where the ground is not read, the square's own standing liquid decides: a wet square has no slot mark, a dry one has it.
test('a square the ground does not read gets its slot marks only where no standing liquid covers it', () => {
  const t = table(takersOf([2, 3, 4, 4], [[0, 900]]));
  const at = wet => walk.marksOfSquare(t, 2, 3, () => null, wet).filter(d => d.group === null);
  assert.equal(at(true).length, 0);
  assert.ok(at(false).length > 0);
});

// A slot's mark stands where its bodies will: the home of the first group of its animal, so a tap on the sign flies to them.
test('a slot mark stands at the home of the first group of its animal, and bodiesOf finds that group', () => {
  const t = table(takersOf([2, 3, 4, 4], [[0, 900]])), marks = walk.marksOfSquare(t, 2, 3, () => null, false);
  assert.ok(marks.length > 0);
  for (const d of marks) {
    const first = t.groupsIn(2, 3).find(g => g.spec.animal === d.animal);
    assert.deepEqual([d.sx * CELL_M + d.home[0], d.sy * CELL_M + d.home[1]], first.home);
    assert.deepEqual(walk.bodiesOf(t, d, [[2, 3]], 0, CELL_M).at, walk.herdAt({ ...d, group: first }, 0, CELL_M));
  }
  assert.equal(walk.bodiesOf(t, marks[0], [[2, 3]], 0, CELL_M).made, false);
  t.groupsIn(2, 3, true, 0);
  assert.equal(walk.bodiesOf(t, marks[0], [[2, 3]], 0, CELL_M).made, true);
});

// The animal a kind is drawn as is the kind's: a slot of young alone is drawn as the slot of adults of its kind.
test('a slot of young alone is drawn as the animals of its kind\'s adults', () => {
  const [adults] = takersOf([0, 0, 1, 1], [[0, 10]]).cells[0].slots;
  assert.deepEqual(walk.pickOfSlot({ ...adults, adults: 0, young: 3, youngKg: 5 }), walk.pickOfSlot(adults));
  assert.deepEqual(walk.pickOfSlot({ ...adults, adults: 0, young: 3, youngKg: 5000 }), walk.pickOfSlot(adults));
});

// A cell's members are dealt over its squares one by one (herds.ts `slotTable`): a cell of 7 members over 16 squares holds a slot of 1 in each of
// its first 7 squares, and its sign stands for the 7, not for each of the 1.
test('the herds of no group of a cell fold into one of its members for each animal, at the place of the largest share', () => {
  const cell = [0, 0, 4, 4], takers = takersOf(cell, [[0, 7]]), t = table(takers), fold = new walk.CellFold(), all = [];
  const cellAt = walk.cellsOfSquares(takers.cells, W, W);
  for (let i = 0; i < 16; i++) for (const d of walk.marksOfSquare(t, i % 4, Math.floor(i / 4), () => null, false)) { all.push(d); fold.add(d, cellAt[d.sy * W + d.sx]); }
  const folded = fold.herds(), animals = new Set(all.map(d => d.animal));
  assert.ok(all.length >= 7 && all.every(d => d.members === 1));
  assert.equal(folded.length, animals.size);
  assert.equal(folded.reduce((n, d) => n + d.members, 0), 7);
  const first = all[0];
  assert.deepEqual([folded[0].sx, folded[0].sy, folded[0].home], [first.sx, first.sy, first.home]);
  assert.equal(all[0].members, 1, 'the herds taken in are not changed');
});

test('a map\'s squares know their cell', () => {
  const cells = [{ cell: 5, west: 0, north: 0, east: 2, south: 2 }, { cell: 9, west: 2, north: 1, east: 4, south: 3 }];
  const at = walk.cellsOfSquares(cells, 4, 3);
  assert.deepEqual([...at], [5, 5, -1, -1, 5, 5, 9, 9, -1, -1, 9, 9]);
});

// A layout is made of herds' content: the same content in another array is the same herds, a changed count, place or group is not.
test('herds of the same content are the same herds, and any change tells them apart', () => {
  const group = {}, herd = (members, home = [1, 2], g = group) => ({ sx: 1, sy: 2, members, animal: 3, length: 1, home, radius: 0, ways: { range: 0 }, group: g });
  assert.ok(walk.sameHerds([herd(4), herd(5)], [herd(4), herd(5)]));
  assert.ok(!walk.sameHerds([herd(4)], [herd(4), herd(5)]));
  assert.ok(!walk.sameHerds([herd(4)], [herd(5)]));
  assert.ok(!walk.sameHerds([herd(4)], [herd(4, [1, 3])]));
  assert.ok(!walk.sameHerds([herd(4)], [herd(4, [1, 2], {})]));
});
