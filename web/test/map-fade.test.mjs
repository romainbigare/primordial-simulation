// Only a change of the world fades (web/src/map-clock.ts `keyframe`). Run after `npx tsc -p .`: `node --test test/map-fade.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const make = (next, shows) => {
  const between = { frames: 1, running: () => true, setKeys() {}, nextKey: () => next, show: s => shows.push(s) };
  const faded = st => (st.fade ? 0.5 : 1);
  return new Function('between', 'faded', 'schedule', 'MOVE_REST_MS', 'keyCount', 'viewOf', `${plain('map-clock')}\nreturn keyframe;`)(between, faded, {}, 0, () => 1, () => ({}));
};
const state = fade => ({ keysFor: 1, keyShare: 1, keyFrom: 0, keyDrawn: 0, owed: null, invalidated: 0, invalidate() { this.invalidated++; }, fade, fadeFrom: null, fadeMs: 0, last: { id: 'last' }, fadeNext() { this.fadeFrom ??= [this.last]; } });

test('a picture drawn for an asset while a keyframe fades is drawn at the share the screen shows, and starts no fade', () => {
  const shows = [], st = state({ from: [], at: 0, ms: 1000 });
  make(null, shows)(st);
  assert.deepEqual(shows, [0.5]);
  assert.equal(st.fadeFrom, null);
  assert.equal(st.keyDrawn, 0.5);
  assert.equal(st.owed, 500);
  assert.equal(st.invalidated, 1);
});

test('after such a picture the key it was fading to is drawn again over the time that was left, and the share never goes back', () => {
  const shows = [], st = state({ from: [], at: 0, ms: 1000 }), key = make(null, shows);
  key(st);
  st.fade = null; // (the picture was shown whole at once)
  key(st);
  assert.deepEqual(shows, [0.5, 1]);
  assert.equal(st.fadeMs, 500);
  assert.equal(st.owed, null);
  assert.equal(st.keyFrom, 0.5);
  assert.deepEqual(st.fadeFrom, [st.last]);
});

test('a keyframe that is due comes in over the last picture', () => {
  const shows = [], st = state(null);
  make({ share: 0.25, wait: 0, ms: 300 }, shows)(st);
  assert.deepEqual(shows, [0.25]);
  assert.equal(st.fadeMs, 300);
  assert.deepEqual(st.fadeFrom, [st.last]);
});
