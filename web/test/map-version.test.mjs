// The versions of the world the plates are drawn of (web/src/map-version.ts). Run after `npx tsc -p .`: `node --test test/map-version.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const timers = new Map();
let nextTimer = 1;
const schedule = { after: (ms, f) => { timers.set(nextTimer, f); return nextTimer++; }, cancel: id => timers.delete(id) };
const between = { frames: 3, at: (share, flowShare, fireMs) => ({ share, flowShare, fireMs }) };
const V = new Function('schedule', 'between', `${plain('map-version')}\nreturn { Versions, flowShareOf, momentOf, SHOWN_MOST_MS };`)(schedule, between);

test('the first version commits with no fade, and is the one shown', () => {
  const v = new V.Versions(), a = v.begin(3, 0, 'day', 500);
  assert.equal(v.current, a);
  v.commit(0);
  assert.equal(v.shown, a);
  assert.equal(v.old, null);
  assert.equal(v.fading(), false);
  assert.equal(v.faded(10), 1);
});

test('a world change fades over the last by its time, and the fade ends once, handing back the old version', () => {
  const v = new V.Versions(), a = v.begin(3, 0, 'day', 0);
  v.commit(0);
  v.begin(4, 0, 'day', 400);
  assert.deepEqual(v.alive(), [a.id, a.id + 1]);
  v.commit(1000);
  assert.equal(v.old.id, a.id);
  assert.equal(v.faded(1200), 0.5);
  assert.equal(v.endFade(1200), null);
  assert.equal(v.endFade(1400), a.id);
  assert.equal(v.old, null);
  assert.equal(v.endFade(1500), null);
});

test('a change that does not fade shows at once with nothing old kept', () => {
  const v = new V.Versions();
  v.begin(3, 0, 'day', 0); v.commit(0);
  v.begin(3, 0, 'night', 0); v.commit(5);
  assert.equal(v.old, null);
  assert.equal(v.shown.look, 'night');
});

test('a version begun while another is pending lets the pending go', () => {
  const v = new V.Versions();
  v.begin(3, 0, 'day', 0); v.commit(0);
  const p = v.begin(4, 0, 'day', 300), q = v.begin(4, 0.5, 'day', 300);
  assert.equal(v.pending, q);
  assert.deepEqual(v.alive().includes(p.id), false);
});

test('whenShown resolves at the commit, at once where nothing waits, and after the longest wait otherwise', async () => {
  const v = new V.Versions();
  await v.whenShown(false);
  v.begin(3, 0, 'day', 0);
  let done = false;
  const waiting = v.whenShown(true).then(() => { done = true; });
  await Promise.resolve();
  assert.equal(done, false);
  v.commit(0);
  await waiting;
  assert.equal(done, true);
  v.begin(4, 0, 'day', 0);
  const late = v.whenShown(true);
  [...timers.values()].forEach(f => f());
  await late;
});

test('a lost context leaves no version shown and no fade', () => {
  const v = new V.Versions();
  v.begin(3, 0, 'day', 0); v.commit(0);
  v.begin(4, 0, 'day', 300); v.commit(1);
  v.lost();
  assert.equal(v.shown, null);
  assert.equal(v.fading(), false);
});

test('a plate is drawn at its own share where the frames are the same, and at share 0 once a newer frame came', () => {
  const a = { id: 1, frames: 3, share: 0.25, look: 'day' };
  assert.equal(V.flowShareOf(a), 0.25);
  between.frames = 4;
  assert.equal(V.flowShareOf(a), 0);
  between.frames = 3;
});

test('a plate of a version is drawn at the version\'s own share of its generations, whatever frame came since', () => {
  const a = new V.Versions().begin(3, 0.25, 'day', 0, 700);
  assert.deepEqual(V.momentOf(a), { share: 0.25, flowShare: 0.25, fireMs: 700 });
  between.frames = 4;
  assert.deepEqual(V.momentOf(a), { share: 0.25, flowShare: 0, fireMs: 700 });
  between.frames = 3;
});
