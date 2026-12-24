// The trails the ground reads (web/src/trail-book.ts `binds`). Run after `npx tsc -p .`: `node --test test/trail-book.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

class Uniforms { constructor(n) { this.buffer = new Array(4 * n).fill(0); this.at = 0; } vec4(...v) { this.buffer.splice(4 * this.at++, v.length, ...v); return this; } }
const { addBox, framedRect, plantRect, PLANT_ASIDE_M, PLANT_NORTH_M } = new Function(`${['layout', 'ground-types', 'plate-grid', 'field-window', 'earth', 'kind_row', 'lattices'].map(plain).join('\n')}\nreturn { addBox, framedRect, plantRect, PLANT_ASIDE_M, PLANT_NORTH_M };`)();
const waiting = [];
const stubs = { Uniforms, framedRect, addBox, plantRect, BIND: { trails: 43 }, TRAIL_SEGS: 64, PathClient: class {}, Priority: {}, schedule: { after: (_, f) => waiting.push(f) }, timed: (_, f) => f(), pathLines: () => [], PATH_SQUARES_MOST: 8, TRAIL_SHOWS: 1, beatenShare: v => 1 - Math.exp(-v / 200), bodyWidthM: b => b.lengthM * 0.25, trailInputs: () => '' };
const { TrailHistory } = new Function('bodyWidthM', `${plain('trail-history')}\nreturn { TrailHistory };`)(stubs.bodyWidthM);
stubs.TrailHistory = TrailHistory;
const names = Object.keys(stubs);
const { TrailBook } = new Function(...names, `${plain('trail-book')}\nreturn { TrailBook };`)(...names.map(n => stubs[n]));

const trail = (x, y) => ({ points: [[x, y], [x + 40, y]], widthM: 2, passes: 8 });
const bookOf = trails => { const b = new TrailBook(); for (const t of trails) { const l = { a:t.points[0], b:t.points[1], width:t.widthM, visits:8, tokens:new Set() }, k = String(t.points), bucket = b.history.bucket(l); b.history.legs.set(k,l); if (!b.history.buckets.has(bucket)) b.history.buckets.set(bucket,new Set()); b.history.buckets.get(bucket).add(k); } return b; };
/** The frame of a draw of a plate whose corner is (x, y) m, a pixel `mpp` m, seen at `mpp`: origin, mpp, seen, and where its first pixel lies. */
const frameAt = (x, y, mpp) => [x, y, mpp, mpp, 0, 0];

test('a plate reads the trails that lie in its own rectangle, whatever view it is drawn for', () => {
  const book = bookOf([trail(100, 100), trail(5000, 5000)]);
  book.sight = () => ({ view: [0, 0, 300, 300], mpp: 1 });
  const one = book.binds(frameAt(0, 0, 1), [0, 0, 256, 256])[43];
  book.sight = () => ({ view: [4000, 4000, 9000, 9000], mpp: 20 });
  const two = book.binds(frameAt(0, 0, 1), [0, 0, 256, 256])[43];
  assert.deepEqual(two, one, 'one look of a plate, two views, the same bytes');
  assert.equal(one[0], 1, 'the one trail inside');
  assert.equal(one[4], 100);
  assert.equal(book.binds(frameAt(0, 0, 1), [150, 150, 40, 40])[43][0], 0, 'a part of the plate away from it reads none');
  assert.equal(book.binds(null, [0, 0, 256, 256])[43][0], 0, 'a look with no trails reads none');
});

const CELL = 2000;
/** A body that walks 3 m east from (x, y) m in three seconds, `times` times: its footfalls, told to `book`. */
let clock = 0;
function walks(book, x, y, times) {
  for (let i = 0; i < times; i++) {
    const t = (clock += 1000), key = { p0: [x, y], v: [1, 0], t0: t, t1: t + 3, alpha: 1, lengthM: 0.4 };
    book.observe(7, key, t, CELL);
    book.observe(7, key, t + 3, CELL);
  }
}
/** The boxes the book tells at its next sending, in metres. */
function sent(book) {
  const out = [];
  book.changed = box => out.push(box.map(v => v * CELL));
  while (waiting.length) waiting.shift()();
  return out;
}

test('a step tells the box of what it draws, not its square', () => {
  const book = new TrailBook();
  walks(book, 100.5, 100.5, 1);
  assert.equal(sent(book).length, 0, 'one passage wears nothing');
  walks(book, 100.5, 100.5, 2);
  const [box, ...more] = sent(book);
  assert.equal(more.length, 0);
  // Half width 0.05 m: the trail reaches 5.72 pixels of 0.5 m, the coarsest that shows it, and the plants it treads down their own reach.
  const r = 5.72 * 0.5;
  assert.ok(Math.abs(box[0] - (100.5 - r - PLANT_ASIDE_M)) < 1e-6 && Math.abs(box[1] - (100.5 - r - PLANT_NORTH_M)) < 1e-6);
  assert.ok(Math.abs(box[2] - (103.5 + r + PLANT_ASIDE_M)) < 1e-6 && Math.abs(box[3] - (100.5 + r + PLANT_ASIDE_M)) < 1e-6);
});

test('near steps join and places far apart stay two', () => {
  const book = new TrailBook();
  walks(book, 100.5, 100.5, 2);
  walks(book, 108.5, 100.5, 2);
  walks(book, 1500.5, 1500.5, 2);
  assert.equal(sent(book).length, 2);
});

test('a leg that draws what it drew when last told tells nothing', () => {
  const book = new TrailBook();
  walks(book, 100.5, 100.5, 300);
  sent(book);
  walks(book, 100.5, 100.5, 300);
  sent(book);
  // (Past some hundreds of passes a passage changes the trodden share by less than an 8-bit step.)
  walks(book, 100.5, 100.5, 1);
  assert.equal(sent(book).length, 0);
});

test('an edit forgets only its place, and tells what it forgot', () => {
  const book = new TrailBook();
  walks(book, 100.5, 100.5, 2);
  walks(book, 1500.5, 1500.5, 2);
  sent(book);
  book.clearHistory([90, 90, 120, 120]);
  const [box, ...more] = sent(book);
  assert.equal(more.length, 0);
  assert.ok(box[2] < 200);
  assert.equal(book.history.near([1400, 1400, 1600, 1600]).length, 1);
});
