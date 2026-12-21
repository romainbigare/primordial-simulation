import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

function card() {
  let now = 0, lost = false, signalled = false;
  const calls = [], measurements = [];
  const clock = { now: () => now };
  const book = { frame: { submit: 'submit', flight: 'flight' } };
  const measure = (key, ms) => measurements.push([key, ms]);
  const gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 1, SYNC_STATUS: 2, SIGNALED: 3,
    PIXEL_PACK_BUFFER: 4, STREAM_READ: 5, FRAMEBUFFER: 6, RGBA: 7, UNSIGNED_BYTE: 8,
    isContextLost: () => lost,
    fenceSync() { calls.push('fence'); now++; return {}; },
    flush() { calls.push('flush'); now += 7; },
    getSyncParameter: () => signalled ? 3 : 0,
    deleteSync() {}, createBuffer: () => ({}), bindBuffer() {}, bufferData() {}, bindFramebuffer() {},
    readPixels() { calls.push('read'); }, getBufferSubData() { calls.push('copy'); }, deleteBuffer() {},
  };
  const WebGl2 = new Function('performance', 'BOOK', 'measured', `${plain('gpu-webgl2')}\nreturn WebGl2;`)(clock, book, measure);
  const back = Object.assign(Object.create(WebGl2.prototype), {
    gl, fences: [], timings: [], batchDepth: 0, flushPending: false, watching: false,
    watch() {}, framebuffer() { return null; },
  });
  const HeldGpu = new Function('performance', 'matchMedia', 'openWebGl2', 'BOOK', 'measured', 'spend',
    `${plain('gpu')}\nreturn HeldGpu;`)(clock, () => ({ matches: false }), () => back, book, measure, () => {});
  const gpu = new HeldGpu(() => {});
  gpu.open({});
  return { gpu, back, calls, measurements, signal: () => { signalled = true; back.tick(); },
    lose: () => { lost = true; back.tick(); }, restore: () => { lost = false; } };
}

test('a batch keeps each fence and flushes once, including nested and exceptional batches', async () => {
  const { gpu, calls, measurements, signal } = card();
  const fences = [];
  assert.throws(() => gpu.batch(() => {
    fences.push(gpu.submit());
    assert.equal(gpu.batch(() => { fences.push(gpu.submit()); return 42; }), 42);
    assert.deepEqual(calls, ['fence', 'fence']);
    throw new Error('stop');
  }), /stop/);
  assert.deepEqual(calls, ['fence', 'fence', 'flush']);
  assert.notEqual(fences[0], fences[1]);
  assert.ok(fences.every(f => !f.landed()));
  assert.deepEqual(measurements, [['submit', 1], ['submit', 1], ['submit', 7], ['map batch flush ms', 7]]);
  signal();
  await Promise.all(fences.map(f => f.done()));
  assert.ok(fences.every(f => f.landed()));
  gpu.batch(() => {});
  assert.equal(calls.filter(x => x === 'flush').length, 1);
});

test('standalone submissions flush immediately and readback in a batch completes after its fence', async () => {
  const { gpu, back, calls, signal } = card();
  const first = gpu.submit();
  assert.deepEqual(calls, ['fence', 'flush']);
  let reading;
  gpu.batch(() => {
    reading = back.read({ w: 1, h: 1 });
    assert.equal(back.readNow({ w: 1, h: 1 }).length, 4);
    gpu.submit();
    assert.deepEqual(calls, ['fence', 'flush', 'read', 'fence', 'read', 'fence']);
  });
  assert.deepEqual(calls, ['fence', 'flush', 'read', 'fence', 'read', 'fence', 'flush']);
  signal();
  await first.done();
  assert.equal((await reading).length, 4);
  assert.equal(calls.at(-1), 'copy');
});

test('context loss settles pending fences without flushing the lost context', async () => {
  const { gpu, calls, lose, restore, signal } = card();
  let fence;
  gpu.batch(() => {
    fence = gpu.submit();
    lose();
  });
  await fence.done();
  assert.equal(fence.landed(), true);
  assert.deepEqual(calls, ['fence']);
  restore();
  gpu.batch(() => { fence = gpu.submit(); });
  assert.deepEqual(calls, ['fence', 'fence', 'flush']);
  signal();
  await fence.done();
});
