// The scripted gestures of the plates' streaming (test/plate-gesture.mjs): every frame covered, every source of one
// version, no slot named that holds another plate, the view sharp soon after rest, and a month shown though the view never rests. The table is printed. Run after
// `npx tsc -p .`: `node --test test/plate-gesture.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { play, playAll, table, nameOf } from './plate-gesture.mjs';
import { P } from './plate-kit.mjs';

/** The cards: ms a batch whatever it holds, ms a megapixel of plates, ms of the screen beside them; and the maps' sizes. First the
 * cards whose whole cost is their pixels, 0.03, 0.05, 0.15 and 0.4 megapixels a frame (a slow phone close in, a phone, a fast
 * phone); then cards with a fixed cost beside the screen's, two of them past a frame together. */
const CARDS = [...[555, 333, 111, 42].map(perMp => ({ fixed: 0, perMp, screen: 0 })),
  { fixed: 2, perMp: 100, screen: 10 }, { fixed: 15, perMp: 30, screen: 10 }, { fixed: 7, perMp: 10, screen: 10 },
  // (An iPhone's measured card: 33 ms a batch with its screen, 70 ms a megapixel.)
  { fixed: 23, perMp: 70, screen: 10 }];
const SIZES = [32, 128];
/** The most ms a megapixel at which the view must be sharp soon after rest (a phone's). */
const PHONE_PER_MP = 111;
/** The frames of a gesture that may show the root alone: those after a lost context. */
const VEIL_MOST = 3;

const results = playAll(SIZES, CARDS);
console.log(table(results));

test('every frame of every gesture is covered, of one version, and names only slots that hold their plate', () => {
  for (const r of results) assert.deepEqual(r.violations, [], `${r.name} (${r.size}, ${nameOf(r.card)})`);
});

test('the root alone is shown for a few frames only: at the start and after a lost context', () => {
  for (const r of results.filter(x => x.card.perMp <= 333)) assert.ok(r.veil <= VEIL_MOST, `${r.name} (${r.size}, ${nameOf(r.card)}): ${r.veil} frames`);
});

test('at most one level is soft within half a second of rest, on a phone and faster cards', () => {
  for (const r of results.filter(x => x.card.perMp <= PHONE_PER_MP)) assert.ok(r.over2Late < 1e-6, `${r.name} (${r.size}, ${nameOf(r.card)}): ${r.over2Late}`);
});

test('the view is sharp again right after a gesture, on a phone and faster cards', () => {
  for (const r of results.filter(x => x.card.perMp <= PHONE_PER_MP)) assert.ok(r.settleS <= 0.5, `${r.name} (${r.size}, ${nameOf(r.card)}): ${r.settleS} s`);
});

test('a season shows by one fade that goes on while the view moves, and the screen reads one version at every frame (every source of the version shown, and of the pending one in a fade)', () => {
  const owner = results.filter(x => x.name.startsWith('the owner') && x.card.perMp <= PHONE_PER_MP);
  for (const r of owner) assert.ok(r.fadeFrames > 0, `${r.name} (${r.size}, ${nameOf(r.card)}): no fade ran`);
  // A season waits for a sharp screen for a while: it may fade wholly at rest, so the moving fade is asked of some card.
  assert.ok(owner.some(r => r.fadeMoving > 0), 'no fade ran over a moving view');
});

test('a month shows though the camera never rests, in a steady pan and in a steady zoom: soon after its longest wait', () => {
  const size = 32, s = 100000, frames = 20 * 60, phone = { w: 390, h: 844 }, card = { fixed: 23, perMp: 70, screen: 10 };
  const moving = (name, at) => ({ name, frames, rest: 1, at, events: { 60: 'version' } });
  for (const sc of [moving('a pan', f => ({ cx: size * 0.3 + f * 1000 / 60 / s, cy: size / 2, s, ...phone })), moving('a zoom out', f => ({ cx: size * 0.4, cy: size / 2, s: s / 2 ** (0.6 * f / 60), ...phone }))]) {
    const r = play(size, sc, card);
    assert.deepEqual([r.violations, r.shows], [[], 1], sc.name);
    assert.ok(r.longestWaitS <= P.MONTH_WAIT_MS / 1000 + 3, `${sc.name}: ${r.longestWaitS} s`);
  }
});

test('seasons that come while a refresh runs wait: a burst of seasons is refreshed fewer times than it has seasons', () => {
  for (const r of results.filter(x => x.name === 'a season every sixth of a second' && x.card.perMp <= PHONE_PER_MP)) assert.ok(r.begun >= 1 && r.begun < 20, `${r.name} (${r.size}, ${nameOf(r.card)}): ${r.begun} refreshes for twenty months`);
});
test('a season that comes in a pan is refreshed: no version stays pending, and the screen ends sharp', () => {
  for (const r of results.filter(x => x.name === 'a season in a pan and a long rest' && x.card.perMp <= PHONE_PER_MP)) {
    assert.equal(r.pending, null, `${r.name} (${r.size}, ${nameOf(r.card)}): a version is still pending`);
    assert.equal(r.shows, r.begun - r.dropped, `${r.name} (${r.size}, ${nameOf(r.card)}): the refreshes begun and not let go were shown`);
    assert.ok(r.over2Late < 1e-6, `${r.name} (${r.size}, ${nameOf(r.card)}): two or more levels soft at rest`);
  }
});

test('seasons that come all the time never stop the screen from getting sharp', () => {
  for (const r of results.filter(x => x.name === 'a season every sixth of a second' && x.card.perMp <= PHONE_PER_MP)) {
    assert.ok(r.begun >= 1, `${r.name} (${r.size}, ${nameOf(r.card)}): no refresh`);
    assert.ok(r.over2Late < 1e-6, `${r.name} (${r.size}, ${nameOf(r.card)}): two or more levels soft at rest (${(100 * r.over2Late).toFixed(1)}%)`);
  }
});

test('at rest the screen is at most one season behind the world: one refresh is pending at a time and it begins as soon as its season is due, in the owner\'s rhythm of a pan, a short rest and a season every 30 s, on a slow phone and faster cards', () => {
  for (const r of results.filter(x => x.name.startsWith('the owner'))) assert.ok(r.behindAtRest <= 1, `${r.name} (${r.size}, ${nameOf(r.card)}): ${r.behindAtRest} seasons behind at rest`);
});
