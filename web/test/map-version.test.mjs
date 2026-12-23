// The versions of the world the plates are drawn of (web/src/map-version.ts). Run after `npx tsc -p .`: `node --test test/map-version.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const between = { epoch: 3, plate: fireMs => ({ share: 1, flowShare: 1, fireMs }) };
const V = new Function('between', `${['layout', 'ground-types', 'plate-grid', 'map-version'].map(plain).join('\n')}\nreturn { Versions, momentOf, behindSquares };`)(between);
const begin = (v, epoch, look = 'day', fireMs = 0, boxes = null, fadeMs = 400) => v.begin({ of: boxes ? 'hand' : 'season', epoch, look, fireMs, cover: 1, land: 1, fields: null, marks: [], boxes, fadeMs, from: 0 });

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

test('a version has its own fade: a season fades long, a box short, a look not at all', () => {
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

test('a season that comes during a refresh is skipped: the next version is of the epoch then, the epochs between are no version', () => {
  const v = new V.Versions(), a = begin(v, 3);
  v.commit(0);
  const b = begin(v, 4);
  between.epoch = 7;
  v.commit(1);
  const c = begin(v, between.epoch);
  assert.equal(c.id, b.id + 1, 'one version for the epochs 5, 6 and 7');
  assert.equal(c.epoch, 7);
  assert.equal(a.id + 1, b.id);
  between.epoch = 3;
});

test('a version of places leaves what lies outside them: its base is the last version of the whole map', () => {
  const v = new V.Versions(), a = begin(v, 3);
  v.commit(0);
  const catchUp = begin(v, 3, 'day', 0, [[0, 0, 1, 1]]);
  assert.equal(a.base, a.id);
  assert.equal(catchUp.base, a.id, 'what lies outside the box is as new as the version of the whole map before');
  v.commit(1);
  const season = begin(v, 4);
  assert.equal(season.base, season.id);
});

test('two places far apart are two boxes: what lies between them is not behind', () => {
  const v = new V.Versions(), all = begin(v, 3);
  v.commit(0);
  const places = begin(v, 3, 'day', 0, [[0, 0, 2, 2], [10, 10, 12, 12]]);
  const behind = squares => V.behindSquares(squares, all.id, places);
  assert.equal(behind([1, 1, 3, 3]), true);
  assert.equal(behind([11, 11, 13, 13]), true);
  assert.equal(behind([5, 5, 7, 7]), false, 'between the two');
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

test('a plate is drawn at the end state of its version, the flows of the latest frames', () => {
  assert.deepEqual(V.momentOf({ id: 1, epoch: 3, look: 'day', fireMs: 700 }), { share: 1, flowShare: 1, fireMs: 700 });
});

test('a fade something waits for ends within a box\'s fade, on from the share it had', () => {
  const v = new V.Versions();
  begin(v, 3); v.commit(0);
  begin(v, 4, 'day', 0, null, 1500); v.commit(0);
  v.hurry(300);
  assert.equal(v.faded(300), 0.2);
  assert.equal(v.endFade(519), false);
  v.hurry(400);
  assert.equal(v.endFade(520), true, 'asked again it ends no later');
});
