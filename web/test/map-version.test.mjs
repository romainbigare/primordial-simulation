// The versions of the world the plates are drawn of (web/src/map-version.ts). Run after `npx tsc -p .`: `node --test test/map-version.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const between = { frames: 3, plate: (flowShare, fireMs) => ({ share: 1, flowShare, fireMs }) };
const V = new Function('between', `${plain('map-version')}\nreturn { Versions, flowShareOf, momentOf };`)(between);
const begin = (v, frames, look = 'day', fireMs = 0, box = null, fadeMs = 400) => v.begin(frames, look, fireMs, 1, 1, box, fadeMs);

test('the first version is shown at once at its commit, with no fade', () => {
  const v = new V.Versions(), a = begin(v, 3);
  assert.equal(v.current, a);
  assert.equal(v.commit(0), true);
  assert.equal(v.shown, a);
  assert.equal(v.pending, null);
  assert.equal(v.fading(), false);
  assert.equal(v.faded(10), 0);
});

test('a refresh fades in over the plates kept by its time, and is the version shown once the fade is over', () => {
  const v = new V.Versions(), a = begin(v, 3);
  v.commit(0);
  const b = begin(v, 4);
  assert.deepEqual(v.alive(), [a.id, b.id]);
  assert.equal(v.commit(1000), false);
  assert.equal(v.fading(), true);
  assert.equal(v.shown, a, 'the plates kept are still the screen\'s');
  assert.equal(v.faded(1200), 0.5);
  assert.equal(v.endFade(1200), false);
  assert.equal(v.endFade(1400), true);
  assert.equal(v.shown, b);
  assert.equal(v.pending, null);
  assert.equal(v.endFade(1500), false);
});

test('a moving view does not cut a fade short: only its own time ends it, and what cannot blend goes over at half', () => {
  const v = new V.Versions(), a = begin(v, 3);
  v.commit(0);
  const b = begin(v, 4);
  v.commit(10);
  assert.equal(v.seen(10), a);
  assert.equal(v.seen(209), a);
  assert.equal(v.seen(210), b, 'half of 400 ms');
  assert.equal(v.endFade(300), false);
  assert.equal(v.endFade(410), true);
  assert.equal(v.seen(410), b);
});

test('a version has its own fade: a month fades long, a box short, a look not at all', () => {
  const v = new V.Versions();
  begin(v, 3); v.commit(0);
  begin(v, 3, 'day', 0, [0, 0, 1, 1], 220);
  v.commit(0);
  assert.equal(v.faded(110), 0.5);
  v.endFade(300);
  begin(v, 3, 'night', 0, null, 0);
  assert.equal(v.commit(5), true);
  assert.equal(v.shown.look, 'night');
});

test('a change that does not fade shows at once', () => {
  const v = new V.Versions();
  begin(v, 3); v.commit(0);
  begin(v, 3, 'night', 0, null, 0);
  assert.equal(v.commit(5), true);
  assert.equal(v.shown.look, 'night');
  assert.equal(v.fading(), false);
});

test('a version begun while another is pending lets the pending go, and its fade with it', () => {
  const v = new V.Versions();
  begin(v, 3); v.commit(0);
  const p = begin(v, 4);
  v.commit(1);
  const q = begin(v, 5);
  assert.equal(v.pending, q);
  assert.equal(v.fading(), false);
  assert.equal(v.alive().includes(p.id), false);
});

test('a month that comes during a refresh is skipped: the next version is of the frames then, the months between are no version', () => {
  const v = new V.Versions(), a = begin(v, 3);
  v.commit(0);
  const b = begin(v, 4);
  between.frames = 7;
  v.commit(1);
  const c = begin(v, between.frames);
  assert.equal(c.id, b.id + 1, 'one version for the months 5, 6 and 7');
  assert.equal(c.frames, 7);
  assert.equal(a.id + 1, b.id);
  between.frames = 3;
});

test('a version of a box is behind-free outside it: its base is the last version of the whole map', () => {
  const v = new V.Versions(), a = begin(v, 3);
  v.commit(0);
  const catchUp = begin(v, 3, 'day', 0, [0, 0, 1, 1]);
  assert.equal(a.base, a.id);
  assert.equal(catchUp.base, a.id, 'what lies outside the box is as new as the version of the whole map before');
  v.commit(1);
  const month = begin(v, 4);
  assert.equal(month.base, month.id);
});

test('a lost context leaves no version shown and no fade', () => {
  const v = new V.Versions();
  begin(v, 3); v.commit(0);
  begin(v, 4); v.commit(1);
  v.lost();
  assert.equal(v.shown, null);
  assert.equal(v.pending, null);
  assert.equal(v.fading(), false);
});

test('a plate is drawn at the end state of its month, the flows at 1 where the frames are the same and at 0 once a newer frame came', () => {
  const a = { id: 1, frames: 3, look: 'day', fireMs: 700 };
  assert.equal(V.flowShareOf(a), 1);
  assert.deepEqual(V.momentOf(a), { share: 1, flowShare: 1, fireMs: 700 });
  between.frames = 4;
  assert.deepEqual(V.momentOf(a), { share: 1, flowShare: 0, fireMs: 700 });
  between.frames = 3;
});
