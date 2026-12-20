// The trails the ground reads (web/src/trail-book.ts `binds`). Run after `npx tsc -p .`: `node --test test/trail-book.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

class Uniforms { constructor(n) { this.buffer = new Array(4 * n).fill(0); this.at = 0; } vec4(...v) { this.buffer.splice(4 * this.at++, v.length, ...v); return this; } }
const stubs = { Uniforms, BIND: { trails: 43 }, TRAIL_SEGS: 64, PathClient: class {}, Priority: {}, schedule: {}, timed: (_, f) => f(), pathLines: () => [], PATH_SQUARES_MOST: 8, TRAIL_SHOWS: 1, beatenShare: () => 0.5, bodyWidthM: () => 1, trailInputs: () => '' };
const { TrailHistory } = new Function('bodyWidthM', `${plain('trail-history')}\nreturn { TrailHistory };`)(b => b.lengthM * 0.25);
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
  const one = book.binds(frameAt(0, 0, 1), [256, 256], 1)[43];
  book.sight = () => ({ view: [4000, 4000, 9000, 9000], mpp: 20 });
  const two = book.binds(frameAt(0, 0, 1), [256, 256], 1)[43];
  assert.deepEqual(two, one, 'one look of a plate, two views, the same bytes');
  assert.equal(one[0], 1, 'the one trail inside');
  assert.equal(one[4], 100);
  assert.equal(book.binds(null, [256, 256], 1)[43][0], 0, 'a look with no trails reads none');
});

test('dirty squares stay separate and each batch is bounded', () => {
  const book = new TrailBook(), changed = [];
  book.cellM = 100; book.changed = box => changed.push(box);
  book.dirtyBox([1,1,2,2]); book.dirtyBox([9999,9999,10000,10000]); book.drainDirty();
  assert.deepEqual(changed, [[0,0,1,1], [99,99,100,100]]);
  for (let x=0; x<100; x++) book.dirtyBox([x*100,0,x*100+1,1]);
  changed.length = 0; book.drainDirty();
  assert.equal(changed.length,64); assert.equal(book.dirty.size,36);
  assert.ok(changed.every(b => b[2]-b[0] === 1 && b[3]-b[1] === 1));
});
test('dirty queue stays bounded without dropping updates', () => {
  const book = new TrailBook(), changed = [];
  book.cellM = 1; book.changed = box => changed.push(box);
  for (let x=0; x<4200; x++) book.dirtyBox([x,0,x+0.5,0.5]);
  assert.ok(book.dirty.size <= 4096);
  while (book.dirty.size) book.drainDirty();
  assert.equal(changed.length,4200);
});
