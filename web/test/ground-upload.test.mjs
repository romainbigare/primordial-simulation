// What the tiles send to the card (web/src/ground-upload.ts `TileUpload`): a tile goes up whole, one job, in the order it came. Run after
// `npx tsc -p .`: `node --test test/ground-upload.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const U = new Function(`${['ground-types', 'cost', 'ground-upload'].map(plain).join('\n')}\nreturn { TileUpload, MOST_TILES, PLANE_A, PLANE_B, PLANE_C };`)();
const META = { size: 14, gutter: 1, list_rows: 2, depths: [3, 5] }, SIDE = 16, PLANES = U.PLANE_A + U.PLANE_B + U.PLANE_C, PIECE_ROWS = META.list_rows;
const fakeGpu = () => ({ boxes: [], texture: () => ({}), write() {}, writeBox(t, data, box, level, layer) { this.boxes.push({ box, layer, n: data.length }); } });
// A tile: its planes, then the rows of its pieces of line.
const tileData = () => new Uint16Array(SIDE * SIDE * PLANES + 4 * SIDE * PIECE_ROWS);

test('a tile goes up whole in one job, each plane once, and is on the card when the job is sent', () => {
  const up = new U.TileUpload(META), gpu = fakeGpu();
  up.send(3, tileData(), undefined);
  assert.equal(up.waits(3), true);
  assert.equal(up.sendTile(gpu), tileData().byteLength + 2 * 4 * U.MOST_TILES * Float32Array.BYTES_PER_ELEMENT);
  assert.equal(up.waits(3), false);
  assert.equal(gpu.boxes.length, 4, 'one write for each plane, and one for the pieces of line under the second');
  assert.ok(gpu.boxes.every(b => b.layer === 3 && b.box[2] === SIDE));
  assert.deepEqual(gpu.boxes.map(b => b.box[3]), [SIDE, SIDE, SIDE, PIECE_ROWS]);
  assert.deepEqual(gpu.boxes.map(b => b.box[1]), [0, 0, 0, SIDE], 'the pieces lie under the areas');
  assert.deepEqual(gpu.boxes.map(b => b.n), [U.PLANE_A, U.PLANE_B, U.PLANE_C].map(w => w * SIDE * SIDE).concat(4 * SIDE * PIECE_ROWS));
  assert.equal(up.sendTile(gpu), 0, 'nothing left to send');
});

test('the tiles go up one a job, the first that came first', () => {
  const up = new U.TileUpload(META), gpu = fakeGpu();
  for (const layer of [5, 2, 7]) up.send(layer, tileData(), undefined);
  up.release(2);
  for (const layer of [5, 7]) { assert.ok(up.sendTile(gpu) > 0); assert.equal(up.waits(layer), false); }
  assert.deepEqual(gpu.boxes.map(b => b.layer), [5, 5, 5, 5, 7, 7, 7, 7]);
  assert.equal(up.any(), false);
});


test('visible arrivals can pass the oldest tile, which stays pending until its whole upload', () => {
  const up = new U.TileUpload(META), gpu = fakeGpu();
  const writeBox = gpu.writeBox;
  gpu.writeBox = function (...args) {
    if (args[4] !== undefined) assert.equal(up.waits(args[4]), true, 'the layer stays pending while any plane is being written');
    writeBox.apply(this, args);
  };
  up.send(1, tileData(), undefined);
  for (let layer = 2; layer <= 10; layer++) {
    up.send(layer, tileData(), undefined);
    up.sendTile(gpu, layer);
  }
  assert.deepEqual(gpu.boxes.filter(b => b.layer !== undefined).filter((_, i) => i % 4 === 0).map(b => b.layer), [2, 3, 4, 5, 6, 7, 8, 9, 1]);
  assert.equal(up.waits(10), true);
});

test('metadata updates write the changed range once and reset restores the full table', () => {
  const up = new U.TileUpload(META), gpu = fakeGpu(), writes = [];
  gpu.write = (texture, data) => writes.push(data.length);
  const kept = { depth: 4, x: 2, y: 3, version: 7 };
  up.previewOver(7);
  up.send(3, tileData(), kept);
  up.sendTile(gpu);
  assert.deepEqual(writes, [8 * U.MOST_TILES]);
  gpu.boxes.length = 0;
  up.previewOver(NaN);
  up.previewOver(7);
  up.previewOver(NaN);
  up.send(4, tileData(), { ...kept, x: 5 });
  up.sendTile(gpu);
  const metadata = gpu.boxes.filter(b => b.layer === undefined);
  assert.deepEqual(metadata.map(b => b.box), [[3, 0, 2, 2]]);
  assert.ok(metadata.every(b => b.n === 8 * U.MOST_TILES), 'box writes read from the whole table');
  up.reset();
  up.send(1, tileData(), kept);
  up.sendTile(gpu);
  assert.deepEqual(writes, [8 * U.MOST_TILES, 8 * U.MOST_TILES]);
});

test('deferred tree blocks keep their own ground windows through other draws of the same size', () => {
  const up = new U.TileUpload(META), gpu = fakeGpu();
  gpu.texture = (_, w, h) => ({ w, h });
  gpu.write = (t, data) => { t.data = data; };
  const page = x => ({ across: 2, window: [x, 0, 2, 1], coarse: [1, 1], data: new Float32Array([x, 0, 2, 1]) });
  const first = page(2), second = page(4);
  const a = up.textures(gpu, first, 0).pages;
  const b = up.textures(gpu, second, 1).pages;
  up.textures(gpu, page(6));
  assert.equal(a.data, first.data);
  assert.equal(b.data, second.data);
  assert.equal(up.textures(gpu, second, 0).pages, a, 'a new decision reuses its slot');
  assert.equal(a.data, second.data);
});

test('a tile made again waits beside the data on the card, which stays till the new one goes over it whole', () => {
  const up = new U.TileUpload(META), gpu = fakeGpu(), kept = { depth: 4, x: 2, y: 3, version: 7 }, told = [];
  const send = () => up.sendTile(gpu, undefined, (depth, x, y, again) => told.push(again));
  up.send(3, tileData(), kept);
  assert.equal(up.onCard(3), undefined);
  send();
  up.send(3, tileData(), { ...kept, version: 8 });
  assert.equal(up.onCard(3), 7, 'the old data is still there');
  send();
  assert.equal(up.onCard(3), 8);
  up.send(3, tileData(), { ...kept, x: 9 });
  assert.equal(up.onCard(3), undefined, 'a layer given to another place holds nothing of it yet');
  send();
  assert.deepEqual(told, [false, true, false]);
});

test('a tile without segments uploads just the three planes', () => {
  const up = new U.TileUpload(META), gpu = fakeGpu();
  up.send(3, new Uint16Array(SIDE * SIDE * PLANES), undefined);
  up.sendTile(gpu);
  assert.deepEqual(gpu.boxes.map(b => b.box[3]), [SIDE, SIDE, SIDE]);
});

test('page and preview writes change drawing contents without invalidating terrain residency', () => {
  const up = new U.TileUpload(META), gpu = fakeGpu();
  up.send(0, tileData(), { depth: 4, x: 0, y: 0, version: 0 });
  up.sendTile(gpu);
  const written = up.written;
  up.previewOver(0);
  up.textures(gpu, { across: 2, window: [0, 0, 1, 1], coarse: [1, 1], data: new Float32Array(24) });
  assert.ok(up.written > written);
  assert.equal(up.uploaded, 1);
});
