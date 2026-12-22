import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain, UNRECORDED } from './kit.mjs';

test('meteor preparation opens a hidden canvas and warms only its programs', () => {
  const calls = [], cv = { style: {}, addEventListener() {} };
  let restore;
  const gpu = { lost: () => false };
  class Effect { programs = []; open() { calls.push('texture'); } restored() { calls.push('restore'); } }
  class Meteor extends Effect { programs = ['meteor', 'cloud']; }
  const deps = {
    ...UNRECORDED,
    BrushFire: Effect, BrushBlow: Effect, BrushMeteor: Meteor, BrushStorm: Effect, BrushWave: Effect,
    document: { createElement: () => cv }, openGpu: (_c, f) => { restore = f; return gpu; },
    notMade: (_gpu, names) => { calls.push(...names); return names; }, spend() {},
    RENDER_FRAME_MS: 1000 / 60,
  };
  const Overlay = new Function(...Object.keys(deps), `${plain('effects-pace')}\n${plain('brush-overlay')}\nreturn BrushOverlay;`)(...Object.values(deps));
  const overlay = new Overlay({ before() { calls.push('canvas'); } }, () => null, () => calls.push('redraw'));
  assert.deepEqual(calls, []);
  overlay.warm('shower');
  assert.equal(cv.style.display, 'none');
  assert.deepEqual(calls, ['canvas', 'meteor', 'cloud']);
  restore();
  assert.deepEqual(calls.slice(3), ['restore', 'restore', 'meteor', 'cloud', 'redraw']);
  overlay.warm('waves');
  assert.equal(calls.at(-1), 'texture');
});
