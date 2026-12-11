// The ways' reader (web/src/ways.ts). Run after `npx tsc -p .`: `node --test test/ways.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const ways = new Function(`${['layout', 'ways', 'way-index'].map(plain).join('\n')}\nreturn { readWays, WAY, WAY_WORDS, WayIndex };`)();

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

test('a cell\'s moves are the members a year of its ways of one kind, and the way of the strongest points at the cell it goes to', () => {
  const middles = new Map([[1, [10, 0]], [2, [0, 10]], [3, [-5, 0]]]), index = new ways.WayIndex(c => middles.get(c) ?? null);
  index.use([{ from: 0, to: 1, root: 4, perYear: 8 }, { from: 0, to: 2, root: 4, perYear: 32 }, { from: 0, to: 2, root: 5, perYear: 64 }, { from: 3, to: 0, root: 4, perYear: 2 }]);
  assert.deepEqual(index.moves(0, 4, [0, 0]), { out: 40, outWay: [0, 1], into: 2, intoWay: [-1, 0] });
  assert.deepEqual(index.moves(7, 4, [0, 0]), { out: 0, outWay: [0, 0], into: 0, intoWay: [0, 0] });
});
