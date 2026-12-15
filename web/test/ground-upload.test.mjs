// What the tiles send to the card (web/src/ground-upload.ts `TileUpload`): a tile goes up whole, one job, in the order it came. Run after
// `npx tsc -p .`: `node --test test/ground-upload.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const U = new Function(`${['ground-types', 'cost', 'ground-upload'].map(plain).join('\n')}\nreturn { TileUpload, PLANE_A, PLANE_B, PLANE_C };`)();
const META = { size: 14, gutter: 1, depths: [3, 5] }, SIDE = 16, PLANES = U.PLANE_A + U.PLANE_B + U.PLANE_C;
const fakeGpu = () => ({ boxes: [], texture: () => ({}), write() {}, writeBox(t, data, box, level, layer) { this.boxes.push({ box, layer, n: data.length }); } });
const tileData = () => new Uint16Array(SIDE * SIDE * PLANES);

test('a tile goes up whole in one job, each plane once, and is on the card when the job is sent', () => {
  const up = new U.TileUpload(META), gpu = fakeGpu();
  up.send(3, tileData(), undefined, 0);
  assert.equal(up.waits(3), true);
  assert.equal(up.sendTile(gpu), SIDE * SIDE * PLANES * 2);
  assert.equal(up.waits(3), false);
  assert.equal(gpu.boxes.length, 3, 'one write for each plane');
  assert.ok(gpu.boxes.every(b => b.layer === 3 && b.box[3] === SIDE));
  assert.deepEqual(gpu.boxes.map(b => b.box[2]), [SIDE, 2 * SIDE, SIDE], 'the areas hold two texels of the texture for each texel of the tile: its numbers and the piece of its line');
  assert.deepEqual(gpu.boxes.map(b => b.n), [U.PLANE_A, U.PLANE_B, U.PLANE_C].map(w => w * SIDE * SIDE));
  assert.equal(up.sendTile(gpu), 0, 'nothing left to send');
});

test('the tiles go up one a job, the first that came first', () => {
  const up = new U.TileUpload(META), gpu = fakeGpu();
  for (const layer of [5, 2, 7]) up.send(layer, tileData(), undefined, 0);
  up.release(2);
  for (const layer of [5, 7]) { assert.ok(up.sendTile(gpu) > 0); assert.equal(up.waits(layer), false); }
  assert.deepEqual(gpu.boxes.map(b => b.layer), [5, 5, 5, 7, 7, 7]);
  assert.equal(up.any(), false);
});
