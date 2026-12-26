// The marks of the small god tools as the page holds them (web/src/blow-book.ts). Run after `npx tsc -p .`: `node --test test/blow-book.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { BlowBook, marksIn, reachM, PLANT_ASIDE_M, PLANT_NORTH_M } = new Function('trace', `${['layout', 'ground-types', 'plate-grid', 'field-window', 'earth', 'kind_row', 'lattices', 'path', 'blow-book'].map(plain).join('\n')}\nreturn { BlowBook, marksIn, reachM, PLANT_ASIDE_M, PLANT_NORTH_M };`)(() => {});
const CELL = 2000;
const ask = (seed, x, y) => ({ kind: 'stomp', path: [[x, y]], widthM: 6, depthM: 0.4, seed });
const scrape = (seed, ...path) => ({ kind: 'flick', path, widthM: 7, depthM: 0.4, seed });
const core = (seed, x, y, age = 0) => ({ path: [[x, y]], widthM: 6, kind: 0, depthM: 0.4, age, seed });
function book() {
  const b = new BlowBook(), told = [];
  b.changed = (squares, hand) => told.push({ squares, hand });
  return { b, told, list: () => b.list().map(m => m.seed) };
}

test('a blow named tells its own squares, as the hand\'s, and its mark does not show before the contact', () => {
  const { b, told } = book();
  b.name(1, ask(7, 10.5, 20.5), CELL, 1320);
  const r = reachM(core(7, 10.5, 20.5)), aside = (r + PLANT_ASIDE_M) / CELL, north = (r + PLANT_NORTH_M) / CELL;
  assert.equal(told.length, 1);
  assert.equal(told[0].hand, true);
  [10.5 - aside, 20.5 - north, 10.5 + aside, 20.5 + aside].forEach((v, i) => assert.ok(Math.abs(told[0].squares[i] - v) < 1e-9, 'its ground, and what the plants it takes drew: farther north, where they stand up the picture'));
  assert.equal(b.from(b.list()), 1320);
  assert.equal(b.from([]), 0, 'a list without it waits for nothing');
});

test('a scrape named again as the finger goes on is one mark, and tells the ground of its new part alone', () => {
  const { b, told, list } = book(), leg = 20 / CELL, path = Array.from({ length: 9 }, (_, i) => [10 + i * leg, 20]);
  b.name(1, scrape(7, ...path.slice(0, 8)), CELL, 0);
  b.name(1, scrape(7, ...path), CELL, 0);
  assert.deepEqual(list(), [7]);
  assert.equal(b.list()[0].path.length, 9, 'the whole path');
  const [first, grown] = told.map(t => t.squares);
  assert.ok(grown[2] > first[2], 'as far as the new end');
  assert.ok(grown[0] > first[0] + 4 * leg, 'and from the old end, not from the beginning');
});

test('a version of places takes a grown mark whole in place of the shorter one', () => {
  const short = { ...core(1, 5, 5), path: [[5, 5], [6, 5]] }, long = { ...short, path: [[5, 5], [6, 5], [7, 5]] };
  assert.deepEqual(marksIn([short], [long], [[6.9, 4.9, 7.1, 5.1]], CELL), [long]);
});

test('the core\'s mark takes the named one\'s place and a month ages every mark: neither tells a square, and no list is changed once given', () => {
  const { b, told } = book();
  b.name(1, ask(7, 10.5, 20.5), CELL, 1320);
  const named = b.list();
  b.set([core(7, 10.5, 20.5)], CELL);
  b.set([core(7, 10.5, 20.5, 0.1)], CELL);
  assert.equal(told.length, 1);
  assert.equal(b.list()[0].age, 0.1);
  assert.equal(named[0].age, 0);
  assert.equal(b.from(b.list()), 0, 'the core has it: it is past its contact');
});

test('a mark that comes is the hand\'s, a mark that wears away is the world\'s, each its own box', () => {
  const { b, told } = book();
  b.set([core(1, 5, 5), core(2, 40, 40)], CELL);
  assert.deepEqual(told.map(t => t.hand), [true, true]);
  assert.ok(told[0].squares[2] < told[1].squares[0], 'two marks far apart are two boxes');
  told.length = 0;
  b.set([core(2, 40, 40)], CELL);
  assert.deepEqual(told.map(t => t.hand), [false]);
});

test('an undo takes the mark and its heap away, and tells their squares', () => {
  const { b, told, list } = book();
  b.name(3, ask(7, 10, 10), CELL, 0);
  b.set([core(7, 10, 10), core(8, 10.02, 10), core(2, 40, 40)], CELL);
  told.length = 0;
  b.undo(3);
  assert.deepEqual(list(), [2]);
  assert.equal(told.length, 2);
  assert.ok(told.every(t => t.hand));
});

test('a version of places holds the shown marks outside its boxes and the latest inside', () => {
  const shown = [core(1, 5, 5), core(2, 40, 40), core(3, 60, 60)], latest = [core(1, 5, 5, 0.5), core(2, 40, 40, 0.5), core(4, 40.5, 40)];
  const got = marksIn(shown, latest, [[39, 39, 41, 41], [59, 59, 61, 61]], CELL);
  assert.deepEqual(got.map(m => [m.seed, m.age]), [[1, 0], [2, 0.5], [4, 0]], 'the mark at 60 is gone from the latest and lies in a box');
});
