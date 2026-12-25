// The pointers on the map (web/src/map-pointer.ts) for a tool that acts at a finger's lift: one finger acts, two move the
// map, and the core hears nothing before the lift. Run after `npx tsc -p .`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

globalThis.window = { innerWidth: 400 };
const stubs = {
  cost: 'export const measured = () => {};',
  schedule: 'export const schedule = { after: () => 1, cancel() {} };',
  'map-camera': 'export const cellAt = () => -1, fit = () => {}, placeUnder = (_st, x, y) => [x / 10, y / 10], zoomAt = st => { st.zooms = (st.zooms ?? 0) + 1; }, cameraLetGo = st => { st.cameraLetGos = (st.cameraLetGos ?? 0) + 1; };',
};
const out = await build({
  stdin: { contents: "export { bindPointer } from './map-pointer.js'; export { Gesture } from './gesture.js';", resolveDir: new URL('../dist/.js', import.meta.url).pathname },
  bundle: true, format: 'esm', write: false,
  plugins: [{ name: 'stubs', setup(b) {
    b.onResolve({ filter: /^\.\/(cost|schedule|map-camera)(\.js)?$/ }, a => ({ path: a.path.slice(2).replace('.js', ''), namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: stubs[a.path] }));
  } }],
});
const { bindPointer, Gesture } = await import(`data:text/javascript,${encodeURIComponent(out.outputFiles[0].text)}`);

/** A map with a tool that acts at a finger's lift, the pointers' events sent by hand. */
function map(how = 'lift') {
  const on = {}, told = [], cam = { s: 1, ox: 0, oy: 0 };
  const cv = { addEventListener: (k, f) => { (on[k] ??= []).push(f); }, setPointerCapture() {} };
  const st = {
    cv, hover: -1, looking: false, redraw() {}, onHover() {},
    gesture: new Gesture(() => cam, c => Object.assign(cam, c), s => s),
    paint: {
      on: () => true, how: () => how,
      start: (x, y, lift) => { told.push(['start', x, y, lift]); return true; },
      move: (x, y) => told.push(['move', x, y]), end: () => told.push(['end']), cancel: () => told.push(['cancel']),
    },
  };
  bindPointer(st);
  const send = (type, id, x, y) => on[type].forEach(f => f({ type, pointerId: id, offsetX: x, offsetY: y, clientX: x, pointerType: 'touch', button: 0, timeStamp: 0, preventDefault() {} }));
  return { st, cam, send, told, names: () => told.map(t => t[0]) };
}

test('a tap aims at once and acts at the lift, where the finger is lifted', () => {
  const m = map();
  m.send('pointerdown', 1, 100, 100);
  assert.deepEqual(m.names(), ['start']);
  m.send('pointerup', 1, 100, 100);
  assert.deepEqual(m.names(), ['start', 'end']);
});

test('a drag moves the aim, not the map', () => {
  const m = map();
  m.send('pointerdown', 1, 100, 100);
  m.send('pointermove', 1, 200, 100);
  m.send('pointerup', 1, 200, 100);
  assert.deepEqual(m.names(), ['start', 'move', 'end']);
  assert.deepEqual(m.cam, { s: 1, ox: 0, oy: 0 });
});

test('a second finger, early or late, calls the aim off; the two move the map with no jump, and the one left does nothing', () => {
  for (const moved of [0, 80]) {
    const m = map();
    m.send('pointerdown', 1, 100, 100);
    if (moved) m.send('pointermove', 1, 100 + moved, 100);
    m.send('pointerdown', 2, 200, 100);
    assert.equal(m.names().at(-1), 'cancel');
    m.st.gesture.apply();
    assert.deepEqual(m.cam, { s: 1, ox: 0, oy: 0 }, 'no jump');
    for (const x of [1, 2]) { m.send('pointermove', 1, 100 + moved, 100 + 10 * x); m.send('pointermove', 2, 200, 100 + 10 * x); }
    m.st.gesture.apply();
    assert.ok(m.cam.oy > 0, 'the two move the map');
    m.send('pointerup', 2, 200, 120);
    const before = { ...m.cam }, told = m.told.length;
    m.send('pointermove', 1, 300, 300);
    m.st.gesture.apply();
    m.send('pointerup', 1, 300, 300);
    assert.deepEqual([m.cam, m.told.length], [before, told]);
    m.send('pointerdown', 3, 100, 100);
    assert.equal(m.names().at(-1), 'start', 'once all are up, a finger acts again');
  }
});

test('a finger left on the map and a new one move it together', () => {
  const m = map();
  m.send('pointerdown', 1, 100, 100);
  m.send('pointerdown', 2, 200, 100);
  m.send('pointerup', 2, 200, 100);
  m.send('pointerdown', 3, 200, 100);
  for (const y of [110, 120]) { m.send('pointermove', 1, 100, y); m.send('pointermove', 3, 200, y); }
  m.st.gesture.apply();
  assert.ok(m.cam.oy > 0 && m.cam.s === 1);
  assert.deepEqual(m.names(), ['start', 'cancel']);
});

test('a cancelled finger does nothing', () => {
  const m = map();
  m.send('pointerdown', 1, 100, 100);
  m.send('pointercancel', 1, 100, 100);
  assert.deepEqual(m.names(), ['start', 'cancel']);
});

test('a finger at the edge of the screen aims nothing', () => {
  for (const x of [10, 390]) {
    const m = map();
    m.send('pointerdown', 1, x, 100);
    m.send('pointerup', 1, x, 100);
    assert.deepEqual(m.names(), []);
  }
});

test('a pointer down lets go what the view stays with, whatever it then does, and the wheel zooms', () => {
  for (const how of ['lift', 'stroke', null]) {
    const m = map(how);
    m.send('pointerdown', 1, 100, 100);
    assert.equal(m.st.cameraLetGos, 1, `${how}`);
    m.send('wheel', 1, 100, 100);
    assert.equal(m.st.zooms, 1);
  }
});
