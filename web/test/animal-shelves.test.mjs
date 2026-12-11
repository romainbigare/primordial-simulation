// The shelves of the animals' array: no two rectangles overlap, none passes the layer or the budget, the least used pack leaves first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { Shelves, Book } = new Function(`${plain('animal-shelves')}\nreturn { Shelves, Book };`)();

/** A small seeded random source. */
const rng = seed => () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
const overlap = (a, b) => a.layer === b.layer && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('placed rectangles never overlap and stay inside their layer', () => {
  const next = rng(7), shelves = new Shelves(3, 256), live = [];
  for (let i = 0; i < 600; i++) {
    if (live.length && next() < 0.4) {
      const [r] = live.splice(Math.floor(next() * live.length), 1);
      shelves.free(r, r.w);
      continue;
    }
    const w = 4 * (4 + Math.floor(next() * 20)), h = 4 * (4 + Math.floor(next() * 20)), p = shelves.alloc([w, h]);
    if (!p) continue;
    const r = { ...p, w, h };
    assert.ok(r.x >= 0 && r.y >= 0 && r.x + w <= 256 && r.y + h <= 256 && r.layer < 3);
    for (const o of live) assert.ok(!overlap(r, o));
    live.push(r);
  }
});

test('the book never holds more than the array, and the least used pack leaves first', () => {
  const book = new Book(1, 128), sizes = [[64, 64], [64, 64]];
  assert.ok(book.add('a', sizes, 1, () => false));
  assert.ok(book.add('b', sizes, 2, () => false));
  assert.equal(book.used(), 128 * 128);
  book.touch('a', 3);
  const got = book.add('c', sizes, 4, () => false);
  assert.deepEqual(got.evicted, ['b']);
  assert.ok(book.used() <= 128 * 128);
});

test('a kept pack never leaves, and a pack with no room is refused whole', () => {
  const book = new Book(1, 128), sizes = [[64, 64], [64, 64]];
  book.add('a', sizes, 1, () => false);
  book.add('b', sizes, 2, () => false);
  assert.equal(book.add('c', sizes, 3, k => k === 'a' || k === 'b'), null);
  assert.deepEqual([...book.packs.keys()].sort(), ['a', 'b']);
  const got = book.add('c', sizes, 3, k => k === 'a');
  assert.deepEqual(got.evicted, ['b']);
  assert.ok(book.packs.has('a'));
});
