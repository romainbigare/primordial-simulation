// The scripted gestures of the plates' streaming (test/plate-gesture.mjs): every frame covered, every source of one
// version, no slot named that holds another plate, and the view sharp soon after rest. The table is printed. Run after
// `npx tsc -p .`: `node --test test/plate-gesture.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { playAll, table } from './plate-gesture.mjs';

/** The renderer's speeds, megapixels a frame (a phone's close and far range, and a desktop card), and the maps' sizes. */
const SPEEDS = [2, 6, 20], SIZES = [32, 128];
/** The frames a gesture may show the root alone for: the first frame and a lost context. */
const VEIL_MOST = 3;

const results = playAll(SIZES, SPEEDS);
console.log(table(results));

test('every frame of every gesture is covered, of one version, and names only slots that hold their plate', () => {
  for (const r of results) assert.deepEqual(r.violations, [], `${r.name} (${r.size}, ${r.mp} MP)`);
});

test('the root alone is shown for a few frames only: at the start and after a lost context', () => {
  for (const r of results) assert.ok(r.veil <= VEIL_MOST, `${r.name} (${r.size}, ${r.mp} MP): ${r.veil} frames`);
});

test('at most one level is soft within half a second of rest, at 6 megapixels a frame and at more', () => {
  for (const r of results.filter(x => x.mp >= 6)) assert.ok(r.over2Late < 1e-6, `${r.name} (${r.size}, ${r.mp} MP): ${r.over2Late}`);
});

test('the view is sharp again right after a gesture, at every speed', () => {
  for (const r of results) assert.ok(r.settleS <= 0.5, `${r.name} (${r.size}, ${r.mp} MP): ${r.settleS} s`);
});

test('a pinch over the whole range never shows more than 2 levels soft where the fingers are', () => {
  for (const r of results.filter(x => x.name.startsWith('pinch'))) assert.ok(r.peak2 < 0.1, `${r.name} (${r.size}, ${r.mp} MP): ${r.peak2}`);
});
