import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
const built = buildSync({ entryPoints: [new URL('../src/animal-wakes.ts', import.meta.url).pathname], bundle: true, format: 'esm', platform: 'node', write: false });
const { AnimalWakes, WAKE_CAPACITY, WAKE_LIFE_S } = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`);
const box = [0, 0, 100, 100];
const key = (x = 10, velocity = 1) => ({ p0: [x, 10], v: [velocity, 0], t0: 0, t1: 20, heading: 0, pose: 2, alpha: 1, lengthM: 2, stride: 1, phase0: 0, animal: 0 });
const grass = (_id, x, y) => ({ kind: 4, x, y, strength: 0.7 });

test('only elapsed visible motion makes a trace and it expires', () => {
  const p = new AnimalWakes(), k = key();
  p.begin(0, box, true); p.observe(1, k, 0, grass); assert.equal(p.events.length, 0);
  p.begin(1, box, true); p.observe(1, k, 1, grass);
  assert.equal(p.events.length, 1); assert.equal(p.events[0].x, 11); assert.equal(p.events[0].dx, 1); assert.equal(p.events[0].born, 1);
  for (let t = 2; t <= 1 + WAKE_LIFE_S; t++) p.begin(t, box, true);
  assert.equal(p.events.length, 0);
});

test('unread ground and stationary non-drinking bodies make no trace', () => {
  const p = new AnimalWakes(), k = key(10, 0);
  p.begin(0, box, true); p.observe(1, k, 0, grass);
  p.begin(1, box, true); p.observe(1, k, 1, grass); assert.equal(p.events.length, 0);
  p.begin(2, box, true); p.observe(1, k, 2, () => null); assert.equal(p.events.length, 0);
  p.begin(3, box, true); p.observe(1, k, 3, (_id,x,y) => ({ kind: 1, x, y, strength: 1 })); assert.equal(p.events.length, 1);
});

test('hidden view, rewind and gaps cannot bridge movement', () => {
  const p = new AnimalWakes(), k = key();
  p.begin(0, box, true); p.observe(1, k, 0, grass);
  p.begin(1, box, false); p.begin(2, box, true); p.observe(1, k, 2, grass); assert.equal(p.events.length, 0);
  p.begin(5, box, true); p.observe(1, k, 5, grass); assert.equal(p.events.length, 0);
  p.begin(4, box, true); p.observe(1, k, 4, grass); assert.equal(p.events.length, 0);
});

test('event and read budgets bound work under crowding', () => {
  const p = new AnimalWakes(), k = key(); let reads = 0;
  const sample = (...args) => { reads++; return grass(...args); };
  p.begin(0, box, true); for (let id = 0; id < 200; id++) p.observe(id, k, 0, sample);
  p.begin(1, box, true); for (let id = 0; id < 200; id++) p.observe(id, k, 1, sample);
  assert.equal(reads, 32); assert.equal(p.events.length, 32);
  for (let t = 2; t <= 10; t++) { p.begin(t, box, true); for (let id = 0; id < 200; id++) p.observe(id, k, t, sample); }
  assert.ok(p.events.length <= WAKE_CAPACITY);
});

test('offscreen traces and future portions never enter the pool', () => {
  const p = new AnimalWakes(), k = key(99, 2);
  p.begin(0, box, true); p.observe(1, k, 0, grass);
  p.begin(1, box, true); p.observe(1, k, 1, grass); assert.equal(p.events.length, 0);
});

test('world reset clears events, body history and diagnostic counts', () => {
  const p = new AnimalWakes(), k = key();
  p.begin(0, box, true); p.observe(1, k, 0, grass);
  p.begin(1, box, true); p.observe(1, k, 1, grass);
  assert.equal(p.debug(1).emitted[4], 1);
  p.reset(); assert.equal(p.debug(1).active, 0); assert.equal(p.debug(1).emitted[4], 0);
  p.begin(2, box, true); p.observe(1, k, 2, grass); assert.equal(p.events.length, 0);
});
