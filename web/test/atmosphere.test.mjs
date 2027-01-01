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
  assert.ok(result[4 * 4 + 2] > 0.4, 'a perched lake can hold fog');
  assert.equal(result[2], 0, 'open sea has no local fog');
  assert.ok(result[4 * 4 + 3] > 0, 'wet high ground can hold cloud');
});

test('a wet ocean stays open while both sides of the coast can grow banks', () => {
  const w = world({ z: field(0), vapor: field(500), rain: field(0.004) });
  const sea = new Uint8Array(9).fill(1);
  const cloud = () => airField(w, sea, 0, null, 273).climate[19];
  const ocean = cloud();
  sea[0] = sea[3] = sea[6] = 0;
  const offshore = cloud();
  sea[1] = sea[4] = sea[7] = 0;
  const onshore = cloud();
  sea.fill(0);
  assert.ok(offshore > ocean + 0.5 && onshore > cloud() + 0.5);
  assert.equal(offshore, onshore);
});

test('ridge lift follows wind direction and ignores underwater depth', () => {
  const z = field(600), gust_east = field(6), gust_south = field(0);
  z[3] = 0; z[5] = 1250;
  const w = world({ z, gust_east, gust_south, vapor: field(550) }), sea = new Uint8Array(9);
  const cloud = () => airField(w, sea, 0, null, 273).climate[19];
  const windward = cloud();
  gust_east.fill(-6);
  assert.ok(windward > cloud() + 0.3);
  gust_east.fill(6); sea[3] = 1;
  const shallow = cloud(); z[3] = -4000;
  assert.equal(cloud(), shallow);
});

test('the coast wraps through the globe seam but not across island edges', () => {
  const sea = new Uint8Array(9);
  sea[2] = sea[5] = sea[8] = 1;
  const fields = { z: field(0), vapor: field(500) };
  const read = globe => airField(world(fields, globe), sea, 0, null, 273).climate[15];
  assert.equal(read(false), 0);
  assert.ok(read(true) > 0.6);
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

test('measured gust, vapor, river, temperature and moisture shape suitability', () => {
  const z = field(100), depth = field(0), filled = field(0), t_air = field(280), vapor = field(0), rain = field(0), flux = field(0);
  const gust_east = field(0), gust_south = field(0), flame = field(0);
  gust_east[4] = 4; gust_south[4] = -2; flame[4] = 0.4; flux[4] = 9000;
  const value = world({ z, depth, filled, t_air, vapor, rain, flux, gust_east, gust_south, flame, litter: field(0.3) });
  const dry = airField(value, new Uint8Array(9), 0, new Uint16Array(36));
  assert.deepEqual(Array.from(dry.climate.slice(16, 18)), [4, -2]);
  assert.ok(Math.abs(dry.litter[4] - (1 - Math.exp(-1))) < 1e-6);
  assert.equal(dry.climate[18], 0);
  vapor[4] = 500; rain[4] = 0.001;
  const moist = airField(value, new Uint8Array(9), 0, new Uint16Array(36));
  assert.ok(moist.climate[4 * 4 + 3] > dry.climate[4 * 4 + 3]);
  const a = new Atmosphere(); a.turn(dry, 1); a.turn(moist, 1);
  assert.ok(Math.abs(a.litterStart[4] - (1 - Math.exp(-1))) < 1e-6);
});

test('precipitation follows the local melt, with blowing snow in wind and thunder in warm damp air', () => {
  const z = field(100), rain = field(0.004), t_ground = field(300), vapor = field(600);
  const gust_east = field(9), gust_south = field(0);
  const w = world({ z, rain, t_ground, vapor, gust_east, gust_south }), sea = new Uint8Array(9);
  sea[0] = 1;
  const read = () => airField(w, sea, 0, null, 270);
  const hot = read();
  assert.deepEqual([...hot.fall.slice(0, 4)], [1, 0, 0, 1]);
  assert.equal(hot.climate[2], 0);
  assert.ok(hot.climate[3] > 0, 'rain brings clouds over water');
  t_ground.fill(270);
  assert.deepEqual([...read().fall.slice(0, 4)], [0.5, 0.5, 0.5, 0]);
  t_ground.fill(265);
  const cold = read();
  assert.deepEqual([...cold.fall.slice(0, 4)], [0, 1, 1, 0]);
  gust_east.fill(0);
  assert.deepEqual([...read().fall.slice(0, 4)], [0, 1, 0, 0]);
  rain.fill(0);
  const dry = read();
  assert.ok(dry.fall.every(v => v === 0));
  const a = new Atmosphere();
  a.turn(hot, 1); a.turn(cold, 1); a.turn(dry, 0.25);
  assert.deepEqual([...a.fallStart.slice(0, 4)], [0.75, 0.25, 0.25, 0.75]);
});

test('snow and plants wake only with enough real wind', () => {
  const z = field(10), depth = field(0), filled = field(0), ice = field(0), t_ground = field(270), plants = field(0);
  const gust_east = field(0), gust_south = field(0); ice[4] = 0.02; plants[4] = 1;
  const value = world({ z, depth, filled, ice, t_ground, plants, gust_east, gust_south });
  const quiet = airField(value, new Uint8Array(9), 0, null); quiet.climate.fill(0);
  const a = new Atmosphere(); a.turn(quiet, 1);
  assert.equal(a.visible(1, 1, 0.1, 0.1, 3, 3, false, 1, true, false, true), false);
  gust_east[4] = 5;
  const windy = airField(value, new Uint8Array(9), 0, null); windy.climate[18] = windy.climate[19] = 0;
  a.turn(windy, 1);
  assert.equal(a.visible(1, 1, 0.1, 0.1, 3, 3, false, 1, false, false, true), true);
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
const { airLive, airFps, airDefer } = new Function('document', 'between', 'viewOf', 'airPhase', 'airUntilWeather', `${plain('layout')}
${plain('map-clock')}\nreturn { airLive, airFps, airDefer };`)(documentStub, clock, s => s.view, airPhase, airUntilWeather);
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
  const season = new Season(), land = { hasAnyDunes: () => false, frame: between.frames, meltingPoint: 273, band: [65, 5], atmosphereSeed: 123, atmosphere: { climate: new Float32Array([1, 0, 0.5, 0.5]), plantCover: new Uint8Array([1]) },
    tiles: { map: { w: 1, h: 1, cell_m: 2000 } }, dryCover: (ice, temp) => { ice[0] = 0; temp[0] = 280; } };
  between.hold(1, 0); season.update(land, null, null);
  const gpu = { writes: 0, texture(_n, w, h) { return { w, h }; }, write() { this.writes++; }, drop() {} };
  const at = ms => {
    between.hold(1, ms);
    const frame = season.binds(gpu, null, 0, false, true, false);
    assert.equal(frame.clouds, ms === 55000);
    return frame.bindings[BIND.season];
  };
  const first = at(55000), writes = gpu.writes;
  assert.deepEqual(first.slice(9, 11), [65, 5]);
  assert.equal(first[17], 55); assert.equal(first[18], 55); assert.equal(first[19], 1);
  assert.equal(at(0)[17], 0); assert.deepEqual(at(55000), first); assert.equal(gpu.writes, writes);
  for (const [earth, reduced] of [[true, true], [false, false]]) {
    const frame = season.binds(gpu, null, 0, false, earth, reduced);
    assert.equal(frame.bindings[BIND.season][19], 0);
    assert.equal(frame.clouds, false);
  }
});


test('wide views draw the clear transition and sleep until the next weather, while close gusts continue', () => {
  const st = map(); st.view.s = st.cam.s = 100;
  assert.ok(Math.abs(airPhase(169999) - 169.999) < 1e-9); assert.equal(airPhase(170000), -1);
  assert.equal(airDefer(st, 170000, 169900), 0, 'draw the final clear frame');
  assert.ok(Math.abs(airDefer(st, 170100, 170000) - 14900) < 1e-6);
  assert.equal(airDefer(st, 185000, 170000), 0, 'resume as the next bank forms');
  assert.equal(airPhase(180000), -1); assert.equal(airPhase(185000), 5);
  st.view.s = st.cam.s = 2000 / 6; assert.ok(airDefer(st, 170100, 170000) > 0, 'a 6 m/px clear view sleeps');
  st.view.s = st.cam.s = 2000; assert.equal(airDefer(st, 170100, 170000), 0, 'close plants keep their breeze');
});

test('the shared timer draws the clear frame once and wakes at the next formation', () => {
  const { Ticks } = new Function(`${plain('ticks')}\nreturn { Ticks };`)();
  const st = map(); st.view.s = st.cam.s = 100;
  let pictures = 0;
  const ticks = new Ticks([{ fps: () => airFps(st), wants: () => true, defer: (now, last) => airDefer(st, now, last), run: () => pictures++ }]);
  assert.equal(ticks.wait(169800), 0); ticks.run(169800); assert.equal(pictures, 1);
  assert.equal(ticks.wait(170000), 0); ticks.run(170000); assert.equal(pictures, 2);
  assert.ok(Math.abs(ticks.wait(170001) - 14999) < 1e-6); ticks.run(175000); assert.equal(pictures, 2);
  assert.equal(ticks.wait(185000), 0); ticks.run(185000); assert.equal(pictures, 3);
});

test('damp high slopes have much less mist than a lake or wet hollow', () => {
  const z = field(2200), depth = field(0), filled = field(1); z[4] = 1900; depth[4] = 5;
  const a = airField(world({ z, depth, filled }), new Uint8Array(9), 0, null).climate;
  assert.ok(a[4 * 4 + 2] > 0.4);
  assert.ok(a[2] < 0.08, `slope mist was ${a[2]}`);
});
