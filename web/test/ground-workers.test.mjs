import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

test('the last terrain worker takes the saved ground after earlier copies are delivered', () => {
  for (const touch of [true, false]) {
    const messages = [];
    class Worker { postMessage(m, transfer) { messages.push(structuredClone(m, { transfer })); } }
    const start = new Function('Worker', 'navigator', 'matchMedia', plain('core-memory') + plain('ground-workers') + '\nreturn startWorkers;')(
      Worker, { hardwareConcurrency: 8 }, () => ({ matches: touch }));
    const parts = new Uint8Array([17, 39]).buffer;
    start('tiles', 'helper', new ArrayBuffer(4), { parts }, {});
    assert.equal(messages.length, touch ? 1 : 2);
    assert.equal(parts.byteLength, 0);
    for (const m of messages) assert.deepEqual([Array.from(new Uint8Array(m.ground.parts)), m.helper], [[17, 39], 'helper']);
  }
});
