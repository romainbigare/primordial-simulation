// The live clock and the key clip (web/src/live-time.ts). Run after `npx tsc -p .`: `node --test test/live-time.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { LIVE_WRAP_S, liveS, liveDiff, clipKey } = new Function(`${['layout', 'live-time'].map(plain).join('\n')}\nreturn { LIVE_WRAP_S, liveS, liveDiff, clipKey };`)();

test('the live clock wraps, and a difference is right across the wrap', () => {
  assert.equal(liveS(5000), 5);
  assert.equal(liveS((LIVE_WRAP_S + 3) * 1000), 3);
  assert.equal(liveS(-1000), LIVE_WRAP_S - 1);
  assert.equal(liveDiff(2, LIVE_WRAP_S - 3), 5);
  assert.equal(liveDiff(LIVE_WRAP_S - 3, 2), -5);
  assert.equal(liveDiff(10, 4), 6);
});

test('a key made now has its times within a quarter wrap of now, whatever its real times', () => {
  const now = 1.7e9 + 12.5;
  const key = clipKey(now - 7200, now + 86400, now);
  assert.equal(liveDiff(key.t0, liveS(now * 1000)), -LIVE_WRAP_S / 4);
  assert.equal(liveDiff(key.t1, liveS(now * 1000)), LIVE_WRAP_S / 4);
  assert.ok(key.dueS > now + 100 && key.dueS < now + LIVE_WRAP_S / 2);
});

test('a key whole in the window is made again at its end, and its times are not moved', () => {
  const now = 1000;
  const key = clipKey(now - 60, now + 300, now);
  assert.equal(key.dueS, now + 300);
  assert.equal(liveDiff(key.t0, liveS((now - 60) * 1000)), 0);
  assert.equal(liveDiff(key.t1, liveS((now + 300) * 1000)), 0);
});

test('a key is due before its times pass half a wrap from now, and never in the past', () => {
  const now = 5e6;
  for (const [t0, t1] of [[now - 1e5, now + 1e5], [now - 10, now - 5], [now + 50, now + 70], [now - 3000, now + 1e6]]) {
    const key = clipKey(t0, t1, now);
    assert.ok(key.dueS >= now);
    const from = Math.max(t0, now - LIVE_WRAP_S / 4);
    assert.ok(key.dueS - from < LIVE_WRAP_S / 2);
  }
});
