// The scripted gestures of the plates' streaming (test/plate-gesture.mjs): every frame covered, every source of one
// version, no slot named that holds another plate, and the view sharp soon after rest. The table is printed. Run after
// `npx tsc -p .`: `node --test test/plate-gesture.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { playAll, table } from './plate-gesture.mjs';

/** The renderer's speeds, megapixels of plates a frame: a slow phone close in, a phone, a fast phone or a desktop card
 * (a phone draws the map's full screen of 1.3 drawn megapixels in 100 ms or more, `AROUND_SLOW_MS` today); and the maps' sizes. */
const SPEEDS = [0.05, 0.15, 0.4], SIZES = [32, 128];
/** The least speed at which the view must be sharp soon after rest (a phone's). */
const PHONE_MP = 0.15;
/** The frames of a gesture that may show the root alone: those after a lost context. */
const VEIL_MOST = 3;

const results = playAll(SIZES, SPEEDS);
console.log(table(results));

test('every frame of every gesture is covered, of one version, and names only slots that hold their plate', () => {
  for (const r of results) assert.deepEqual(r.violations, [], `${r.name} (${r.size}, ${r.mp} MP)`);
});

test('the root alone is shown for a few frames only: at the start and after a lost context', () => {
  for (const r of results) assert.ok(r.veil <= VEIL_MOST, `${r.name} (${r.size}, ${r.mp} MP): ${r.veil} frames`);
});

test('at most one level is soft within half a second of rest, on a phone and faster cards', () => {
  for (const r of results.filter(x => x.mp >= PHONE_MP)) assert.ok(r.over2Late < 1e-6, `${r.name} (${r.size}, ${r.mp} MP): ${r.over2Late}`);
});

test('the view is sharp again right after a gesture, on a phone and faster cards', () => {
  for (const r of results.filter(x => x.mp >= PHONE_MP)) assert.ok(r.settleS <= 0.5, `${r.name} (${r.size}, ${r.mp} MP): ${r.settleS} s`);
});

test('a season shows by one fade that goes on while the view moves, and the screen reads one version at every frame (every source of the version shown, and of the pending one in a fade)', () => {
  const owner = results.filter(x => x.name.startsWith('the owner') && x.mp >= PHONE_MP);
  for (const r of owner) assert.ok(r.fadeFrames > 0 && r.fadeMoving > 0, `${r.name} (${r.size}, ${r.mp} MP): no fade ran over a moving view`);
});

test('seasons that come while a refresh runs wait: a burst of seasons is refreshed fewer times than it has seasons', () => {
  for (const r of results.filter(x => x.name === 'a season every sixth of a second' && x.mp >= 0.15)) assert.ok(r.begun >= 1 && r.begun < 20, `${r.name} (${r.size}, ${r.mp} MP): ${r.begun} refreshes for twenty months`);
});
test('a season that comes in a pan is refreshed: no version stays pending, and the screen ends sharp', () => {
  for (const r of results.filter(x => x.name === 'a season in a pan and a long rest' && x.mp >= 0.15)) {
    assert.equal(r.pending, null, `${r.name} (${r.size}, ${r.mp} MP): a version is still pending`);
    assert.equal(r.shown, 1 + r.begun, `${r.name} (${r.size}, ${r.mp} MP): the refreshes begun were shown`);
    assert.ok(r.over2Late < 1e-6, `${r.name} (${r.size}, ${r.mp} MP): two or more levels soft at rest`);
  }
});

test('seasons that come all the time never stop the screen from getting sharp', () => {
  for (const r of results.filter(x => x.name === 'a season every sixth of a second' && x.mp >= 0.15)) {
    assert.ok(r.begun >= 1, `${r.name} (${r.size}, ${r.mp} MP): no refresh`);
    assert.ok(r.over2Late < 1e-6, `${r.name} (${r.size}, ${r.mp} MP): two or more levels soft at rest (${(100 * r.over2Late).toFixed(1)}%)`);
  }
});

test('at rest the screen is at most one season behind the world: one refresh is pending at a time and it begins as soon as its season is due, in the owner\'s rhythm of a pan, a short rest and a season every 30 s, on a phone and faster cards (a card of 0.05 MP a frame draws the view\'s new places of the month shown first, and the month waits)', () => {
  for (const r of results.filter(x => x.name.startsWith('the owner') && x.mp >= PHONE_MP)) assert.ok(r.behindAtRest <= 1, `${r.name} (${r.size}, ${r.mp} MP): ${r.behindAtRest} seasons behind at rest`);
});
