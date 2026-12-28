import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
const built = buildSync({ entryPoints: [new URL('../src/canopy.ts', import.meta.url).pathname], bundle: true, format: 'esm', platform: 'node', write: false });
const { cellSide } = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`);

test('a square knows its cell side from the cells of the squares', () => {
  // A map of 8 by 4 squares: a cell of 4 squares a side, then a block of 2, single squares and cells of 2.
  const rows = ['0000 11 23', '0000 11 45', '0000 66 77', '0000 66 77'].map(r => [...r.replace(/ /g, '')].map(Number));
  const of = Uint32Array.from(rows.flat()), side = i => cellSide(of, 8, i);
  assert.deepEqual([...of.keys()].map(side), [
    4, 4, 4, 4, 2, 2, 1, 1,
    4, 4, 4, 4, 2, 2, 1, 1,
    4, 4, 4, 4, 2, 2, 2, 2,
    4, 4, 4, 4, 2, 2, 2, 2,
  ]);
});
