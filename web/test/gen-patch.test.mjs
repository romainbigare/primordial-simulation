// The numbers of a generation made from another (web/src/gen-patch.ts). Run after `npx tsc -p .`: `node --test test/gen-patch.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { patchedTable, relayered, TABLE_PLANES } = new Function(`${['layout', 'gen-patch'].map(plain).join('\n')}\nreturn { patchedTable, relayered, TABLE_PLANES };`)();
const W = 3, H = 2, PLANES = 4 * TABLE_PLANES * W * H;

/** Two frames of `rows` rows each of a map of `W` x `H` squares, every number `v`. */
const table = (rows, v) => new Float32Array(2 * 4 * rows * W).fill(v);

test('a patched table holds the shown numbers outside its squares and the latest inside, in both frames, with the latest ponds under the planes', () => {
  const shownRows = TABLE_PLANES * H, rows = TABLE_PLANES * H + 1; // (A lake was dug: the latest has a row of ponds.)
  const got = patchedTable(table(shownRows, 1), table(rows, 2), W, H, shownRows, rows, Uint32Array.of(4));
  assert.equal(got.length, 2 * 4 * rows * W);
  for (let f = 0; f < 2; f++) {
    const at = 4 * f * rows * W;
    for (let k = 0; k < PLANES; k += 4) assert.equal(got[at + k], (k / 4) % (W * H) === 4 ? 2 : 1, `frame ${f}, texel ${k / 4}`);
    assert.ok(got.subarray(at + PLANES, at + 4 * rows * W).every(v => v === 2), 'the ponds are the latest');
  }
});

test('a field laid with more layers keeps each frame\'s and adds zeros', () => {
  const got = relayered(Uint16Array.of(1, 2, 3, 4), 2, 1, 2);
  assert.deepEqual([...got], [1, 2, 0, 0, 3, 4, 0, 0]);
});
