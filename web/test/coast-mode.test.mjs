import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

function coast(build, mode, clock) {
  const model = new Function('COAST_BUILD', 'location', 'viewOf', 'between', 'document',
    ['coast-mode', 'map-clock', 'map-compose'].map(plain).join('\n') + '\nreturn { coastMode, currentOf, waterLive };');
  return model(build, { search: '?mode=' + mode }, () => ({ s: 1 }), { isHeld: () => false, now: () => ({ realS: clock.time }) }, { hidden: false });
}

test('only the coastal entry can change water rendering and each mode changes one thing', () => {
  const clock = { time: 5, fps: 60 };
  const st = { beat: { visible: new Set([1]), pace: { stopped: () => false, fpsAt: () => clock.fps } },
    look: { mode: 'earth' }, arrays: { current: { a: {}, b: {} }, water: () => 1 }, land: { watered: () => true },
    drawnDpr: () => 2, cellM: 2000, cam: { s: 160000 } };
  for (const mode of ['quiet', 'light', 'frozen', 'cache', 'scale', 'unknown', 'constructor', 'baseline']) for (const build of [true, false]) {
    clock.time = 5; clock.fps = 60;
    const m = coast(build, mode, clock), current = m.currentOf(st), frozen = build && mode === 'frozen';
    assert.equal(m.waterLive(st), !(build && mode === 'quiet'));
    assert.equal(current.skipLight, build && mode === 'light');
    assert.equal(current.a, st.arrays.current.a);
    assert.equal(current.layer(0), 1);
    assert.equal(current.step, 1 / 60);
    assert.equal(current.time, frozen ? 0 : 5);
    clock.time = 12; clock.fps = 30;
    const redraw = m.currentOf(st);
    assert.equal(redraw.time, frozen ? current.time : 12);
    assert.equal(redraw.step, frozen ? current.step : 1 / 30);
    assert.equal(m.waterLive(st), !(build && mode === 'quiet'));
    assert.equal(redraw.skipLight, build && mode === 'light');
    if (!build) assert.equal(m.coastMode, 'baseline');
  }
});
