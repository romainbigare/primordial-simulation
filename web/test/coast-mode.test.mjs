import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

function coast(build, mode) {
  const model = new Function('COAST_BUILD', 'location', 'viewOf', 'between', 'document',
    ['coast-mode', 'map-clock', 'map-compose'].map(plain).join('\n') + '\nreturn { coastMode, currentOf, waterLive };');
  return model(build, { search: '?mode=' + mode }, () => ({ s: 1 }), { isHeld: () => false, now: () => ({ realS: 5 }) }, { hidden: false });
}

test('only the coastal entry can change water rendering and each mode changes one thing', () => {
  const st = { beat: { visible: new Set([1]), pace: { stopped: () => false, fpsAt: () => 60 } },
    look: { mode: 'earth' }, arrays: { current: { a: {}, b: {} }, water: () => 1 }, land: { watered: () => true },
    drawnDpr: () => 2, cellM: 2000, cam: { s: 160000 } };
  for (const mode of ['quiet', 'light', 'cache', 'scale', 'unknown', 'constructor', 'baseline']) for (const build of [true, false]) {
    const m = coast(build, mode), current = m.currentOf(st);
    assert.equal(m.waterLive(st), !(build && mode === 'quiet'));
    assert.equal(current.skipLight, build && mode === 'light');
    assert.equal(current.a, st.arrays.current.a);
    assert.equal(current.layer(0), 1);
    assert.equal(current.step, 1 / 60);
    assert.equal(current.time, 5);
    if (!build) assert.equal(m.coastMode, 'baseline');
  }
});
