// Exercise the effects canvas independently of the map's screen fence.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain, UNRECORDED } from './kit.mjs';

test('a busy effects canvas follows the submitted camera and only sends the latest state', () => {
  const listeners = {}, style = {}, cv = { style, addEventListener: (name, f) => { listeners[name] = f; } };
  let busy = false, lost = false, restore, redraws = 0, ticks = 0;
  const frames = [];
  const drawn = [];
  const gpu = {
    warmCanvas() { drawn.push('warm'); },
    tick() { ticks++; }, lost: () => lost, begin() {}, sample: (_name, draw) => draw(),
    pass: () => { drawn.push('pass'); return { end() {} }; },
    submit() { assert.equal(busy, false); busy = true; return { landed: () => !busy, ms: () => 16 }; },
  };
  class Effect {
    programs = [];
    shows() { return true; }
    open() {}
    restored() {}
    draw(_pass, f, data) { frames.push([f.now, data]); }
  }
  const deps = {
    ...UNRECORDED,
    BrushFire: Effect, BrushBlow: Effect, BrushMeteor: Effect, BrushStorm: Effect, BrushWave: Effect,
    window: { devicePixelRatio: 1 }, document: { createElement: () => cv },
    openGpu: (_c, fn) => { restore = fn; return gpu; }, notMade: () => [], spend() {}, RENDER_FRAME_MS: 1000 / 60,
  };
  const Overlay = new Function(...Object.keys(deps), `${plain('effects-pace')}\n${plain('brush-overlay')}\nreturn BrushOverlay;`)(...Object.values(deps));
  const over = { clientWidth: 300, clientHeight: 200, before() {} };
  const brush = new Overlay(over, () => null, () => { redraws++; });
  const show = (now, ox = 0, s = 1) => brush.show({ now, ox, oy: 0, s, squareM: 2000 },
    { meteor: now, fire: null, wave: null, storm: null, blow: null });
  assert.equal(show(1), true);
  assert.deepEqual(drawn, ['warm', 'pass'], 'the canvas uses are warmed before the clearing pass');
  assert.equal(show(2, 6, 2), false);
  assert.equal(style.transform, 'translate(6px, 0px) scale(2)');
  over.clientWidth++;
  assert.equal(show(3), false);
  assert.equal(style.display, 'none');
  busy = false;
  assert.equal(show(4), true);
  assert.deepEqual(frames, [[1, 1], [4, 4]]);
  assert.equal(ticks, 4);
  assert.equal(style.transform, '');
  lost = true;
  listeners.webglcontextlost();
  assert.equal(style.display, 'none');
  assert.equal(show(5), true, 'wait for restoration without requesting a loop of redraws');
  busy = lost = false;
  restore();
  assert.equal(redraws, 1);
  assert.equal(show(6), true);
  brush.show({}, null);
  assert.equal(style.display, 'none');
});
