import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const TileBuilds = new Function(plain('ground-build') + '\nreturn TileBuilds;')();
test('two workers receive the same changed links, including removal and a fresh sample graph', () => {
  const messages = [];
  const worker = { postMessage(m, transfer) { messages.push(structuredClone(m, { transfer })); } };
  const t = new TileBuilds([{ worker }, { worker }], 0, () => 0);
  const a = new Uint8Array([1, 2, 3]), b = new Uint8Array([2, 3, 4]);
  const finish = () => { t.made(); t.made(); t.more(); };
  t.forks(a); t.rebuild(null, true);
  assert.deepEqual(messages.map(m => [...new Uint8Array(m.forks)]), [[1,2,3],[1,2,3]]);
  t.forks(b); t.rebuild(null, true);
  t.forks(a.slice()); finish();
  assert.equal(messages.length, 2);
  t.rebuild({version: 1, relief: new Uint8Array([9])}, true);
  assert.deepEqual([...new Uint8Array(messages[3].forks)], [1,2,3]);
  t.forks(new Uint8Array()); t.rebuild(null, true); finish();
  assert.equal(messages.length, 6);
  assert.equal(messages[4].forks.byteLength, 0);
  assert.equal(messages[5].forks.byteLength, 0);
  finish();
  assert.equal(t.versionAt(t.gen), 1);
});
