// The cosmetic square field and its animation gate use real inputs and the existing map clock.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { airField, Atmosphere, airPhase, airUntilWeather } = new Function('decode', 'unhalf', `${plain('atmosphere')}\nreturn { airField, Atmosphere, airPhase, airUntilWeather };`)((w, _f, name) => w.values[name], x => x);
const world = (values, globe = false) => ({ meta: { w: 3, h: 3, globe }, index: new Map(Object.keys(values).map((x, i) => [x, i])), values });
const field = (value) => new Float32Array(9).fill(value);

test('a high inland lake and a wet hollow qualify, while the open sea is clear', () => {
  const z = field(2200), depth = field(0), filled = field(0), plants = field(0);
  z[4] = 1900; depth[4] = 5; filled[4] = 1;
  const w = world({ z, depth, filled, plants }), sea = new Uint8Array(9); sea[0] = 1;
  const result = airField(w, sea, 0, null).climate;
  assert.ok(result[4 * 4 + 2] >= 0.65, 'a perched lake can hold fog');
  assert.equal(result[2], 0, 'open sea has no local fog');
  assert.ok(result[4 * 4 + 3] > 0, 'wet high ground can hold cloud');
});

test('missing height is neutral and wind uses the same two-component data as water', () => {
  const wind = new Uint16Array(36); wind[8] = 3; wind[9] = 4;
  const empty = airField(world({}), new Uint8Array(9), 0, wind);
  assert.ok(empty.climate.every(v => v === 0));
  const plants = field(0); plants[4] = 1;
  const live = airField(world({ z: field(0), plants }), new Uint8Array(9), 0, wind);
  assert.deepEqual(Array.from(live.climate.slice(16, 18)), [3, 4]);
  assert.equal(live.plantCover[4], 1);
  assert.equal(live.plantCover[3], 0);
  assert.equal(airField(world({ z: field(0), plants }), new Uint8Array(9), 0, null).plantCover[4], 1, 'calm plants can show the prevailing breeze');
});

test('sand motion requires a dry, windy square', () => {
  const z = field(10), depth = field(0), filled = field(0.2), wind = new Uint16Array(36).fill(0);
  wind[8] = 4;
  const square = world({ z, depth, filled });
  const first = airField(square, new Uint8Array(9), 0, wind);
  assert.ok(Math.abs(first.dry[4] - 0.8) < 1e-6);
  // The gate includes one square of padding. Isolate sand from cloud on all nine squares.
  for (let i = 0; i < 9; i++) first.climate[4 * i + 2] = first.climate[4 * i + 3] = 0;
  const a = new Atmosphere(); a.turn(first, 1);
  assert.equal(a.visible(1, 1, 0.1, 0.1, 3, 3, false, 1, false, true), true);
  filled[4] = 1;
  const wet = airField(square, new Uint8Array(9), 0, wind);
  for (let i = 0; i < 9; i++) wet.climate[4 * i + 2] = wet.climate[4 * i + 3] = 0;
  a.turn(wet, 1);
  assert.equal(a.visible(1, 1, 0.1, 0.1, 3, 3, false, 1, false, true), false);
});

test('turning a month keeps the shown climate continuous, and visibility wraps across a globe', () => {
  const a = new Atmosphere(), from = new Float32Array(36), to = new Float32Array(36), next = new Float32Array(36);
  from[2] = 0.2; to[2] = 1; next[2] = 0.5;
  const flags = new Uint8Array(9);
  a.turn({ climate: from, plantCover: flags }, 1);
  a.turn({ climate: to, plantCover: flags }, 1);
  const before = a.start[2] + 0.25 * (a.end[2] - a.start[2]);
  a.turn({ climate: next, plantCover: flags }, 0.25);
  assert.ok(Math.abs(a.start[2] - before) < 1e-6);
  assert.equal(a.visible(3, 0, 0.1, 0.1, 3, 3, true, 0, true), true);
  assert.equal(a.visible(3, 0, 0.1, 0.1, 3, 3, false, 0, true), false);
});

const documentStub = { hidden: false };
const clock = { held: false, isHeld() { return this.held; } };
const { airLive, airFps, airDefer } = new Function('document', 'between', 'viewOf', 'airPhase', 'airUntilWeather', `${plain('map-clock')}\nreturn { airLive, airFps, airDefer };`)(documentStub, clock, s => s.view, airPhase, airUntilWeather);
function map() {
  return { reducedMotion: false, land: { hasDunesIn: () => false }, look: { mode: 'earth' }, beat: { pace: { stopped: () => false, fps: () => 24 } },
    view: { x: 0, y: 0, w: 1, h: 1, s: 2000 }, cam: { ox: 0, s: 2000 }, cv: { clientWidth: 100 },
    cellM: 2000, drawnDpr: () => 1, season: { airVisible: () => true }, globe: null };
}
test('animation uses a bounded cadence and stops for reduced motion, held shots and data views', () => {
  const st = map(); assert.equal(airLive(st), true); assert.equal(airFps(st), 6);
  st.view.s = st.cam.s = 4000; assert.equal(airFps(st), 12);
  st.reducedMotion = true; assert.equal(airLive(st), false); st.reducedMotion = false;
  clock.held = true; assert.equal(airLive(st), false); clock.held = false;
  st.look.mode = 'layer'; assert.equal(airLive(st), false); st.look.mode = 'earth';
  documentStub.hidden = true; assert.equal(airLive(st), false); documentStub.hidden = false;
  st.view.s = st.cam.s = 10; assert.equal(airLive(st), false);
});

test('held time rewinds change only the uniform and never rewrite the cached climate texture', () => {
  class TestUniforms {
    constructor() { this.values = []; }
    vec4(...v) { this.values.push(...v, ...Array(4 - v.length).fill(0)); return this; }
    get buffer() { return this.values; }
  }
  const src = ['data', 'layout', 'scene-clock', 'between', 'atmosphere', 'season'].map(plain).join('\n');
  const { Season, between, BIND } = new Function('document', 'Uniforms', 'storedColour', 'BARE_RGB', 'BARK_DIR', 'half', `${src}\nreturn { Season, between, BIND };`)(
    { hidden: false, addEventListener() {} }, TestUniforms, () => [0, 0, 0], [0, 0, 0], [0, 0, 0], x => x);
  const season = new Season(), land = { hasAnyDunes: () => false, frame: between.frames, meltingPoint: 273, atmosphereSeed: 123, atmosphere: { climate: new Float32Array([1, 0, 0.5, 0.5]), plantCover: new Uint8Array([1]) },
    tiles: { map: { w: 1, h: 1, cell_m: 2000 } }, dryCover: (ice, temp) => { ice[0] = 0; temp[0] = 280; } };
  between.hold(1, 0); season.update(land, null, null);
  const gpu = { writes: 0, texture(_n, w, h) { return { w, h }; }, write() { this.writes++; }, drop() {} };
  const at = ms => { between.hold(1, ms); return season.binds(gpu, null, 0, false, true, false)[BIND.season]; };
  const first = at(55000), writes = gpu.writes;
  assert.equal(first[17], 55); assert.equal(first[18], 55); assert.equal(first[19], 1);
  assert.equal(at(0)[17], 0); assert.deepEqual(at(55000), first); assert.equal(gpu.writes, writes);
  assert.equal(season.binds(gpu, null, 0, false, true, true)[BIND.season][19], 0, 'reduced motion bypasses weather');
  assert.equal(season.binds(gpu, null, 0, false, false, false)[BIND.season][19], 0, 'data views bypass weather');
});


test('wide views draw the clear transition and sleep until the next weather, while close gusts continue', () => {
  const st = map(); st.view.s = st.cam.s = 100;
  assert.ok(Math.abs(airPhase(154999) - 154.999) < 1e-9); assert.equal(airPhase(155000), -1);
  assert.equal(airDefer(st, 155000, 154900), 0, 'draw the final clear frame');
  assert.ok(Math.abs(airDefer(st, 155100, 155000) - 44900) < 1e-6);
  assert.equal(airDefer(st, 200000, 155000), 0, 'resume as the next bank forms');
  assert.equal(airPhase(180000), -1); assert.equal(airPhase(200000), 20);
  st.view.s = st.cam.s = 2000 / 6; assert.ok(airDefer(st, 155100, 155000) > 0, 'a 6 m/px clear view sleeps');
  st.view.s = st.cam.s = 2000; assert.equal(airDefer(st, 155100, 155000), 0, 'close plants keep their breeze');
});

test('the shared timer draws the clear frame once and wakes at the next formation', () => {
  const { Ticks } = new Function(`${plain('ticks')}\nreturn { Ticks };`)();
  const st = map(); st.view.s = st.cam.s = 100;
  let pictures = 0;
  const ticks = new Ticks([{ fps: () => airFps(st), wants: () => true, defer: (now, last) => airDefer(st, now, last), run: () => pictures++ }]);
  assert.equal(ticks.wait(154800), 0); ticks.run(154800); assert.equal(pictures, 1);
  assert.equal(ticks.wait(155000), 0); ticks.run(155000); assert.equal(pictures, 2);
  assert.ok(Math.abs(ticks.wait(155001) - 44999) < 1e-6); ticks.run(160000); assert.equal(pictures, 2);
  assert.equal(ticks.wait(200000), 0); ticks.run(200000); assert.equal(pictures, 3);
});

test('damp high slopes have much less mist than a lake or wet hollow', () => {
  const z = field(2200), depth = field(0), filled = field(1); z[4] = 1900; depth[4] = 5;
  const a = airField(world({ z, depth, filled }), new Uint8Array(9), 0, null).climate;
  assert.ok(a[4 * 4 + 2] > 0.8);
  assert.ok(a[2] < 0.08, `slope mist was ${a[2]}`);
});
