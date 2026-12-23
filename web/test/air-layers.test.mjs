// The effects over the map, layers of the live layer: one with nothing to show asks for no frame and draws nothing, one
// with something draws over its box only and is drawn whether god mode is open or not (it reads the events alone).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { StormLayer, BrushFireLayer, MeteorLayer, SoftTarget, AirGround, FrameBudget } = new Function('notMade', 'spend', 'performance', 'Uniforms',
  `${['layout', 'soft-target', 'frame-budget', 'air-frame', 'air-storm', 'air-fire', 'air-meteor'].map(plain).join('\n')}\nreturn { StormLayer, BrushFireLayer, MeteorLayer, SoftTarget, AirGround, FrameBudget };`)(() => [], () => {}, { now: () => 1000 }, class { vec4() { return this; } });

const gpu = { texture: (_l, w, h) => ({ w, h }), write() {}, drop() {} };
const frame = () => ({ gpu, ox: 0, oy: 0, s: 100, d: 1, w: 200, h: 200, map: { cellM: 1000, w: 8, h: 8 }, waiting: [], binds: {}, soft: new SoftTarget(), budget: new FrameBudget() });
const drawn = (layer, f) => {
  const calls = [], pass = { draw: (name, d) => calls.push([name, d.rect]) };
  layer.draw?.(pass, f, {});
  layer.above?.(pass, f, {});
  return calls;
};

test('a layer with nothing to show costs no frame, no upload and no draw', () => {
  const storm = new StormLayer(() => null, () => false, new AirGround(() => assert.fail('the ground is not read'))), fire = new BrushFireLayer(() => null, () => ({}));
  for (const layer of [storm, fire]) {
    const f = { ...frame(), gpu: {} };
    assert.deepEqual(layer.frame(f), { moves: false, nextMs: Infinity, trees: false });
    assert.deepEqual(drawn(layer, f), []);
  }
});

test('a layer draws over the box of what it shows, and keeps the map drawing while more is to come', () => {
  const fire = new BrushFireLayer(() => ({ at: [1000, 1000], radiusM: 100, progress: 0.5, burstMs: -1 }), () => ({})), f = frame();
  assert.equal(fire.frame(f).moves, true);
  assert.deepEqual(drawn(fire, f), [['brushfire', [74, 58, 52, 68]]]);
  const waiting = new StormLayer(() => null, () => true, new AirGround(() => null));
  assert.equal(waiting.frame(frame()).moves, true);
});

test('each meteor cloud draws over its own box, and none where it is out of the view', () => {
  const asked = [], hit = (at) => ({ at, craterM: 20, age: 1, wet: false, strong: 1, seed: 1 });
  const layer = new MeteorLayer(() => ({ falling: [], landed: [hit([300, 300]), hit([900000, 300])], wind: [0, 0] }), () => false, new AirGround(() => null));
  const f = { ...frame(), s: 1000, w: 2000, h: 2000, map: { cellM: 1000, w: 1000, h: 1000 } };
  f.soft.add = (name, rect) => asked.push([name, rect]);
  layer.frame(f);
  assert.equal(asked.length, 1);
  assert.ok(asked[0][1][2] < f.w * f.d || asked[0][1][3] < f.h * f.d, 'not the whole screen');
});

test('on the ground a landing draws its dust while the shock is seen, or its spray, and its light over it; the bodies lie over the clouds', () => {
  const hit = (age, wet) => ({ at: [300, 300], craterM: 20, age, wet, strong: 1, seed: 1 });
  const body = { head: [1, 1], headM: 1, done: 0.5, top: [0, 0], fallS: 1, seed: 1, under: [1, 1], underTop: [0, 0] };
  const layer = new MeteorLayer(() => ({ falling: [body], landed: [hit(1, false), hit(30, false), hit(1, true)], wind: [0, 0] }), () => false, new AirGround(() => null));
  const f = { ...frame(), gpu: { ...gpu, ready: () => true }, s: 1000, w: 2000, h: 2000 };
  f.soft.add = () => {};
  f.soft.binds = () => ({});
  layer.frame(f);
  const under = [], over = [], pass = list => ({ draw: name => list.push(name) });
  layer.draw(pass(under), f, {});
  layer.above(pass(over), f, {});
  assert.deepEqual(under, ['meteor_shock', 'meteor_glow', 'meteor_glow', 'meteor_splash', 'meteor_glow']);
  assert.deepEqual(over, ['meteor_fall']);
});
