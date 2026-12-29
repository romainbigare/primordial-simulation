// The shelves of the animals' array: no two rectangles overlap, none passes the layer or the budget, the least used pack leaves first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { ANIMALS, plain } from './kit.mjs';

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
  assert.ok(book.add('a', null, sizes, 1, () => false).places);
  assert.ok(book.add('b', null, sizes, 2, () => false).places);
  assert.equal(book.used(), 128 * 128);
  book.touch('a', 3);
  const got = book.add('c', null, sizes, 4, () => false);
  assert.deepEqual(got.evicted, ['b']);
  assert.ok(book.used() <= 128 * 128);
});

test('a kept pack never leaves, and a pack with no room is refused, naming every pack that left for it', () => {
  const book = new Book(1, 128), sizes = [[64, 64], [64, 64]];
  book.add('a', null, sizes, 1, () => false);
  book.add('b', null, sizes, 2, () => false);
  assert.deepEqual(book.add('c', null, sizes, 3, k => k === 'a' || k === 'b'), { places: null, evicted: [] });
  assert.deepEqual([...book.packs.keys()].sort(), ['a', 'b']);
  const big = book.add('d', null, [[128, 128], [64, 64]], 4, k => k === 'a');
  assert.deepEqual([big.places, big.evicted], [null, ['b']]);
  assert.deepEqual([...book.packs.keys()], ['a']);
  book.add('b', null, sizes, 2, () => false);
  const got = book.add('c', null, sizes, 3, k => k === 'a');
  assert.deepEqual(got.evicted, ['b']);
  assert.ok(book.packs.has('a'));
});

test('the last pack of a kind never leaves for room: the bigger sizes of a kind leave first', () => {
  const book = new Book(1, 128), sizes = [[64, 64], [64, 64]];
  book.add('cow-48', 'cow', [[32, 32]], 1, () => false);
  book.add('cow-96', 'cow', [[64, 64]], 2, () => false);
  book.add('fox-48', 'fox', [[32, 32]], 3, () => false);
  book.add('fox-96', 'fox', [[64, 32]], 4, () => false);
  const got = book.add('wolf-48', 'wolf', [[64, 64]], 5, () => false);
  assert.ok(got.places);
  assert.ok(got.evicted.every(k => k.endsWith('96')));
  for (const kind of ['cow', 'fox']) assert.ok(book.packs.has(`${kind}-48`));
});

test('many kinds at the smallest size fit in the array together', () => {
  const book = new Book(4, 512), small = Array.from({ length: 60 }, () => [36, 28]);
  let held = 0;
  for (let k = 0; k < 12; k++) if (book.add(`k${k}`, `k${k}`, small, k, () => false).places) held++;
  assert.equal(held, 12);
  assert.equal(book.packs.size, 12);
});

test('the smallest size of every baked kind fits the phone array, in any order they come', () => {
  const dir = new URL('../textures/animals/', import.meta.url), files = readdirSync(dir).filter(f => /-base-48\.png$/.test(f));
  const cellsOf = f => {
    const d = readFileSync(new URL(f, dir));
    for (let i = 8; i < d.length; i += 12 + d.readUInt32BE(i)) {
      if (d.toString('latin1', i + 4, i + 8) !== 'anBx') continue;
      const c = d.subarray(i + 8), n = c.readUInt16LE(2);
      return Array.from({ length: n }, (_, j) => [c.readUInt16LE(8 + 12 * j) + 4, c.readUInt16LE(10 + 12 * j) + 4]);
    }
  };
  const cells = files.map(cellsOf), next = rng(5);
  assert.equal(files.length, ANIMALS.entries.filter(e => e.cells > 0).length);
  // (The phone's array: 19 layers of 512, 4 clear texels about a cell: animal-store.ts.)
  for (let round = 0; round < 50; round++) {
    const book = new Book(19, 512), order = cells.map((c, i) => [next(), i]).sort((a, b) => a[0] - b[0]);
    for (const [, i] of order) assert.ok(book.add(files[i], files[i], cells[i], 1, () => false), `${files[i]} in round ${round}`);
  }
});
// Test actual cell boxes, including the clear texels the phone leaves around each cell.
function smallCells(entry) {
  const dir = new URL('../textures/animals/', import.meta.url);
  const d = readFileSync(new URL(`${entry.name}-base-48.png`, dir));
  for (let i = 8; i < d.length; i += 12 + d.readUInt32BE(i)) {
    if (d.toString('latin1', i + 4, i + 8) !== 'anBx') continue;
    const c = d.subarray(i + 8), n = c.readUInt16LE(2);
    return Array.from({ length: n }, (_, j) => [c.readUInt16LE(8 + 12 * j) + 4, c.readUInt16LE(10 + 12 * j) + 4]);
  }
  throw new Error(`${entry.name}: no table`);
}

function fitsPhone(entries) {
  const book = new Book(19, 512);
  for (const entry of entries) {
    const result = book.add(entry.name, entry.name, smallCells(entry), 1, () => true);
    assert.ok(result.places, `${entry.name} has room`);
    assert.deepEqual(result.evicted, []);
  }
}

test('the animals at the smallest size fit the phone in baked order', () => {
  fitsPhone(ANIMALS.entries.slice(0, ANIMALS.animal_count).filter(e => e.cells));
});

test('the people bench and deer fit the phone in shuffled orders', () => {
  const names = ['human-woman', 'human-child', 'human-man-strike', 'human-woman-talk', 'human-man-talk', 'human-woman-carry', 'human-man-ride', 'human-wall', 'human-roof', 'human-pile', 'human-path', 'roe_deer'];
  const entries = ANIMALS.entries.filter(e => names.includes(e.name)), next = rng(5);
  assert.equal(entries.length, names.length);
  for (let round = 0; round < 50; round++) fitsPhone(entries.map(e => [next(), e]).sort((a, b) => a[0] - b[0]).map(([, e]) => e));
});
