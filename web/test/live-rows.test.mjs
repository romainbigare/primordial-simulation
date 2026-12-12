// The live layer's row table (web/src/live-rows.ts). Run after `npx tsc -p .`: `node --test test/live-rows.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { rowStore } = new Function(`${['live-rows'].map(plain).join('\n')}\nreturn { rowStore };`)();

/** A GPU that counts what is sent: whole writes and boxes (west, north, width, height in texels). */
const fakeGpu = () => {
  const gpu = { wholes: 0, boxes: [], texture: (label, w, h) => ({ label, w, h }), write() { gpu.wholes++; }, writeBox(_t, _data, box) { gpu.boxes.push(box); } };
  return gpu;
};
const ROW_BYTES = 4 * 16;

test('a slot stays with its id, a freed slot is given again, and a full table gives -1', () => {
  const rows = rowStore(fakeGpu(), 4, 3);
  assert.deepEqual([10, 20, 30].map(id => rows.slotOf(id)), [0, 1, 2]);
  assert.equal(rows.slotOf(20), 1);
  assert.equal(rows.slotOf(40), -1);
  rows.free(20);
  assert.equal(rows.live, 2);
  assert.equal(rows.slotOf(40), 1);
  assert.equal(rows.reach, 3);
});

test('a row is a view in place of its own floats, laid across the table by lines', () => {
  const gpu = fakeGpu(), rows = rowStore(gpu, 4, 1000);
  assert.equal(rows.texture.w, 512 * 4);
  assert.equal(rows.texture.h, 2);
  const a = rows.row(0), b = rows.row(513);
  assert.equal(a.length, 16);
  assert.equal(rows.row(0), a);
  a.fill(1); b.fill(2);
  rows.touch(0); rows.touch(513);
  rows.flush(gpu, 1e9);
  assert.deepEqual(gpu.boxes, [[0, 0, 4, 1], [4, 1, 4, 1]]);
});

test('the whole table is written once, then only the touched rows, in runs along a line', () => {
  const gpu = fakeGpu(), rows = rowStore(gpu, 4, 1000);
  assert.equal(gpu.wholes, 1);
  for (const slot of [5, 6, 7, 9, 511, 512]) { rows.slotOf(slot); }
  for (const slot of [5, 6, 7, 9, 511, 512]) rows.touch(slot);
  const sent = rows.flush(gpu, 1e9);
  assert.deepEqual(gpu.boxes, [[20, 0, 12, 1], [36, 0, 4, 1], [2044, 0, 4, 1], [0, 1, 4, 1]]);
  assert.equal(sent, 6 * ROW_BYTES);
  assert.equal(rows.flush(gpu, 1e9), 0);
  assert.equal(gpu.wholes, 1);
});

test('a flush never sends more than its budget but one row, and the rest follows', () => {
  const gpu = fakeGpu(), rows = rowStore(gpu, 4, 100);
  for (let i = 0; i < 10; i++) { rows.slotOf(i); rows.touch(i); }
  assert.equal(rows.flush(gpu, 3 * ROW_BYTES + 5), 3 * ROW_BYTES);
  assert.equal(rows.flush(gpu, 10), ROW_BYTES);
  assert.equal(rows.flush(gpu, 1e9), 6 * ROW_BYTES);
  assert.equal(rows.flush(gpu, 1e9), 0);
  assert.equal(gpu.wholes, 1);
});

test('a freed row reads zero after the next flush, and a lost context sends every row again', () => {
  const gpu = fakeGpu(), rows = rowStore(gpu, 4, 10);
  const slot = rows.slotOf(7);
  rows.row(slot).fill(3);
  rows.touch(slot);
  rows.slotOf(8);
  rows.flush(gpu, 1e9);
  rows.free(7);
  assert.ok(rows.row(slot).every(v => v === 0));
  assert.equal(rows.flush(gpu, 1e9), ROW_BYTES);
  rows.lost();
  assert.equal(rows.flush(gpu, 1e9), 2 * ROW_BYTES);
});
