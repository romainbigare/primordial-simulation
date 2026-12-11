// The ways' reader (web/src/ways.ts). Run after `npx tsc -p .`: `node --test test/ways.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const ways = new Function(`${['layout', 'ways'].map(plain).join('\n')}\nreturn { readWays, WAY, WAY_WORDS };`)();

test('the reader gives each record by the names the core writes it under, and skips a part of a record', () => {
  const { WAY: W, WAY_WORDS: N } = ways;
  const out = new DataView(new ArrayBuffer(4 * N * 2 + 4));
  [[3, 9, 1, 0.5], [7, 2, 4, 64]].forEach(([from, to, root, perYear], i) => {
    out.setUint32(4 * (i * N + W.from), from, true); out.setUint32(4 * (i * N + W.to), to, true);
    out.setUint32(4 * (i * N + W.root), root, true); out.setFloat32(4 * (i * N + W.perYear), perYear, true);
  });
  assert.deepEqual(ways.readWays(new Uint8Array(out.buffer)), [{ from: 3, to: 9, root: 1, perYear: 0.5 }, { from: 7, to: 2, root: 4, perYear: 64 }]);
  assert.deepEqual(ways.readWays(new Uint8Array(0)), []);
});
