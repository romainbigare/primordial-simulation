import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { WaterPace, Ticks } = new Function(plain('pace') + '\n' + plain('ticks') + '\nreturn { WaterPace, Ticks };')();

function frames(pace, start, end, observation, interval = 1000 / 60) {
  for (let now = start; now < end; now += interval) pace.pressure(now, ...observation(now));
}
const normal = () => [true, 1, 17];
const pressure = () => [true, 1, 70];

test('normal delivery, startup, hidden, sparse work and isolated spikes do not throttle', () => {
  const pace = new WaterPace();
  frames(pace, 0, 500, pressure);
  assert.equal(pace.fps(), 60);
  frames(pace, 500, 5000, normal);
  pace.pressure(5000, true, 100, 100);
  frames(pace, 5020, 8000, normal);
  frames(pace, 8000, 14000, () => [false, 100, 100]);
  frames(pace, 14000, 22000, pressure, 300);
  frames(pace, 22000, 28000, () => [true, null, null]);
  assert.equal(pace.fps(), 60);
});

test('sustained screen pressure reduces requests and healthy work recovers after the hold', () => {
  const pace = new WaterPace();
  let requests = 0, normalRequests = 0, downAt = 0, recoveredAt = 0;
  const ticks = new Ticks([
    { fps: () => pace.fpsAt(0.0125), wants: () => true, run: () => requests++ },
    { fps: () => 60, wants: () => true, run: () => normalRequests++ },
  ]);
  for (let now = 0; now < 15000; now += 1000 / 60) {
    pace.pressure(now, ...(now < 1700 ? pressure() : normal()));
    if (!downAt && pace.fps() === 30) downAt = now;
    if (downAt && !recoveredAt && pace.fps() === 60) recoveredAt = now;
    ticks.run(now);
  }
  assert.ok(downAt >= 1500 && downAt < 1700, `down at ${downAt}`);
  assert.ok(recoveredAt >= downAt + 10000 && recoveredAt < 13500, `recovered at ${recoveredAt}`);
  assert.ok(requests < 650 && normalRequests >= 899);
  console.log(`synthetic: down ${downAt.toFixed(0)} ms, recovered ${recoveredAt.toFixed(0)} ms, ${requests} of ${normalRequests} requests / 15 s`);
});

test('submit pressure and intermittent old screen fences count, while sparse windows do not', () => {
  const submit = new WaterPace();
  frames(submit, 0, 2000, () => [true, 35, null]);
  assert.equal(submit.fps(), 30);
  const fence = new WaterPace();
  let frame = 0;
  frames(fence, 0, 2000, () => [true, 1, ++frame % 3 === 0 ? 55 : 17]);
  assert.equal(fence.fps(), 30);
  const sparse = new WaterPace();
  frames(sparse, 0, 10000, pressure, 200);
  assert.equal(sparse.fps(), 60);
});

test('fresh hardware results take precedence and stale results allow fallback', () => {
  const pace = new WaterPace();
  for (let now = 0; now < 5000; now += 1000 / 60) {
    if (Math.round(now) % 500 < 17) pace.time(1, now);
    pace.pressure(now, ...pressure());
  }
  assert.equal(pace.fps(), 60);
  frames(pace, 5000, 8500, pressure);
  assert.equal(pace.fps(), 30);
  for (let i = 0; i < 3; i++) pace.time(50, 8600 + i);
  assert.equal(pace.fps(), 20);
});

test('fence pressure alone never stops the water clock and hardware feedback takes over', () => {
  const pace = new WaterPace();
  frames(pace, 0, 12000, pressure);
  assert.equal(pace.fps(), 12);
  assert.equal(pace.stopped(12000), false);
  assert.equal(pace.source(12000), 'fence');
  pace.time(2, 12001);
  assert.equal(pace.source(12001), 'timer');
  assert.equal(pace.source(16000), 'idle');
});

test('busy slow cadence backs off to the achieved rate and recovers', () => {
  const pace = new WaterPace();
  frames(pace, 0, 12000, () => [true, 1, 29, 0.01, 1], 1000 / 19);
  assert.equal(pace.fps(), 20);
  frames(pace, 12000, 30000, () => [true, 1, 17, 0.01, 1]);
  assert.equal(pace.fps(), 60);
  console.log('synthetic: 19 completions/s settles at 20 fps and recovers to 60');
});

test('composition pressure counts independently of submit and fence', () => {
  const pace = new WaterPace();
  frames(pace, 0, 12000, () => [true, 1, 17, 0.01, 31], 1000 / 30);
  assert.equal(pace.fps(), 30);
  console.log('synthetic: 31 ms composition at 30 completions/s settles at 30 fps');
});

test('composition and fence together show busy cadence', () => {
  const pace = new WaterPace();
  frames(pace, 0, 12000, () => [true, 1, 15, 0.01, 15], 1000 / 19);
  assert.equal(pace.fps(), 20);
});

test('zoom, ordinary frame quantization and idle cadence do not cause backoff', () => {
  for (const [interval, zoom, fence] of [[1000 / 12, 10, 29], [1000 / 20, 1, 29], [1000 / 40, 0.01, 17], [1000 / 19, 0.01, 1]]) {
    const pace = new WaterPace();
    frames(pace, 0, 12000, () => [true, 1, fence, zoom, 1], interval);
    assert.equal(pace.fps(), 60, `interval ${interval}, zoom ${zoom}, fence ${fence}`);
  }
});

test('hardware timing overrides composition and cadence feedback', () => {
  const pace = new WaterPace();
  for (let now = 0; now < 5000; now += 1000 / 19) {
    pace.time(1, now);
    pace.pressure(now, true, 1, 29, 0.01, 35);
  }
  assert.equal(pace.fps(), 60);
});
