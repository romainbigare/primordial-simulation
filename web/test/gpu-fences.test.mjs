// The fences behind what was sent to the card (web/src/gpu-webgl2.ts). Run after `npx tsc -p .`: `node --test test/gpu-fences.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain, UNRECORDED } from './kit.mjs';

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
  const WebGl2 = new Function('performance', 'BOOK', 'measured', 'reportError', 'calling', 'called', `${plain('gpu-webgl2')}\nreturn WebGl2;`)(clock, book, measure, error => errors.push(error), UNRECORDED.calling, UNRECORDED.called);
  const back = Object.assign(Object.create(WebGl2.prototype), {
    gl, resources: { create() {}, allocate() {}, delete() {}, lose() {} }, fences: [], timings: [], lossGeneration: 0, watching: false,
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

test('a submission places its fence and flushes at once, and a readback completes after its own fence', async () => {
  const { gpu, back, calls, signalOne } = card();
  const first = gpu.submit();
  assert.deepEqual(calls, ['fence', 'flush']);
  const reading = back.read({ w: 1, h: 1 });
  assert.deepEqual(calls, ['fence', 'flush', 'read', 'fence', 'flush']);
  signalOne(0);
  await first.done();
  assert.ok(first.landed());
  signalOne(1);
  assert.equal((await reading).length, 4);
  assert.equal(calls.at(-1), 'copy');
});

test('context loss settles pending fences without deleting their syncs', async () => {
  const { gpu, calls, lose, restore, signal } = card();
  let fence = gpu.submit();
  lose();
  await fence.done();
  assert.equal(fence.landed(), true);
  assert.deepEqual(calls, ['fence', 'flush']);
  restore();
  fence = gpu.submit();
  signal();
  await fence.done();
});

test('a failed sync finishes only on the error path before releasing waiters', async () => {
  const { gpu, calls, errors, fail } = card();
  fail();
  const fence = gpu.submit();
  assert.deepEqual(calls, ['fence', 'finish', 'flush']);
  assert.equal(errors.length, 1);
  await fence.done();
  assert.ok(fence.landed());
});

test('a read from a lost context does not copy after restoration', async () => {
  const { back, calls, lose, restore } = card();
  const read = back.read({ w: 1, h: 1 });
  lose();
  restore();
  assert.deepEqual([...await read], [0, 0, 0, 0]);
  assert.ok(!calls.includes('copy'));
});
