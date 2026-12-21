import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

function card() {
  let now = 0, lost = false, signalled = false, fail = false;
  const calls = [], measurements = [], errors = [], syncs = [];
  const clock = { now: () => now };
  const book = { frame: { submit: 'submit', flight: 'flight' } };
  const measure = (key, ms) => measurements.push([key, ms]);
  const gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 1, SYNC_STATUS: 2, SIGNALED: 3,
    PIXEL_PACK_BUFFER: 4, STREAM_READ: 5, FRAMEBUFFER: 6, RGBA: 7, UNSIGNED_BYTE: 8,
    isContextLost: () => lost,
    fenceSync() { calls.push('fence'); now++; if (fail) return null; const sync = { ready: false }; syncs.push(sync); return sync; },
    finish() { calls.push('finish'); },
    flush() { calls.push('flush'); now += 7; },
    getSyncParameter: sync => signalled || sync.ready ? 3 : 0,
    deleteSync() { calls.push('delete sync'); }, createBuffer: () => ({}), bindBuffer() {}, bufferData() {}, bindFramebuffer() {},
    readPixels() { calls.push('read'); }, getBufferSubData() { calls.push('copy'); }, deleteBuffer() {},
  };
  const WebGl2 = new Function('performance', 'BOOK', 'measured', 'reportError', `${plain('gpu-webgl2')}\nreturn WebGl2;`)(clock, book, measure, error => errors.push(error));
  const back = Object.assign(Object.create(WebGl2.prototype), {
    gl, resources: { create() {}, allocate() {}, delete() {}, lose() {} }, fences: [], timings: [], batchDepth: 0, flushPending: false, batchFence: null, lossGeneration: 0, watching: false,
    watch() {}, framebuffer() { return null; },
  });
  const HeldGpu = new Function('performance', 'matchMedia', 'openWebGl2', 'BOOK', 'measured', 'spend',
    `${plain('gpu')}\nreturn HeldGpu;`)(clock, () => ({ matches: false }), () => back, book, measure, () => {});
  const gpu = new HeldGpu(() => {});
  gpu.open({});
  return { gpu, back, calls, measurements, errors, advance: ms => { now += ms; }, signal: () => { signalled = true; back.tick(); },
    signalOne: index => { syncs[index].ready = true; back.tick(); },
    lose: () => { lost = true; back.tick(); }, restore: () => { lost = false; }, fail: () => { fail = true; } };
}

test('nested exceptional batches share one physical fence and retain logical times', async () => {
  const { gpu, calls, measurements, signal, advance } = card();
  const fences = [];
  assert.throws(() => gpu.batch(() => {
    fences.push(gpu.submit());
    advance(4);
    assert.equal(gpu.batch(() => { fences.push(gpu.submit()); return 42; }), 42);
    assert.deepEqual(calls, []);
    throw new Error('stop');
  }), /stop/);
  assert.deepEqual(calls, ['fence', 'flush']);
  assert.notEqual(fences[0], fences[1]);
  assert.ok(fences.every(f => f.shared));
  assert.ok(fences.every(f => !f.landed()));
  assert.equal(fences[0].ms() - fences[1].ms(), 4);
  assert.equal(measurements.filter(([key]) => key === 'map fence shared').length, 1);
  assert.deepEqual(measurements.filter(([key]) => key === 'map fence creation ms'), [['map fence creation ms', 1]]);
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
    assert.deepEqual(calls, ['fence', 'flush', 'read', 'fence', 'read']);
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
  assert.deepEqual(calls, []);
  restore();
  gpu.batch(() => { fence = gpu.submit(); });
  assert.deepEqual(calls, ['fence', 'flush']);
  signal();
  await fence.done();
});

test('a failed sync finishes only on the error path before releasing waiters', async () => {
  const { gpu, calls, errors, fail } = card();
  fail();
  let first, second;
  gpu.batch(() => { first = gpu.submit(); second = gpu.submit(); });
  assert.deepEqual(calls, ['fence', 'finish', 'flush']);
  assert.equal(errors.length, 1);
  await Promise.all([first.done(), second.done()]);
  assert.ok(first.landed() && second.landed() && first.shared && second.shared);
});

test('readback can finish before the shared screen fence', async () => {
  const { gpu, back, calls, signalOne } = card();
  let first, second, read;
  gpu.batch(() => {
    first = gpu.submit();
    read = back.read({ w: 1, h: 1 });
    second = gpu.submit();
  });
  assert.deepEqual(calls, ['read', 'fence', 'fence', 'flush']);
  signalOne(0);
  await read;
  assert.ok(!first.landed() && !second.landed());
  assert.equal(calls.filter(x => x === 'copy').length, 1);
  signalOne(1);
  await Promise.all([first.done(), second.done()]);
  assert.equal(calls.filter(x => x === 'delete sync').length, 2);
});

test('loss after submission settles all logical handles without deleting the sync', async () => {
  const { gpu, calls, lose } = card();
  let first, second;
  gpu.batch(() => { first = gpu.submit(); second = gpu.submit(); });
  const waiting = [first.done(), second.done()];
  lose();
  await Promise.all(waiting);
  assert.ok(first.landed() && second.landed());
  assert.deepEqual(calls, ['fence', 'flush']);
});

test('a read from a lost context does not copy after restoration', async () => {
  const { back, calls, lose, restore } = card();
  const read = back.read({ w: 1, h: 1 });
  lose();
  restore();
  assert.deepEqual([...await read], [0, 0, 0, 0]);
  assert.ok(!calls.includes('copy'));
});
