// What the tiles send to the card (web/src/ground-upload.ts `TileUpload`): a tile larger than a job goes up in bands of rows and is on
// the card only when its last row is. Run after `npx tsc -p .`: `node --test test/ground-upload.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const U = new Function(`${['ground-types', 'ground-upload'].map(plain).join('\n')}\nreturn { TileUpload, PLANE_A, PLANE_B, PLANE_C, MOST_TILES };`)();
const META = { size: 14, gutter: 1, depths: [3, 5] }, SIDE = 16, PER_ROW = SIDE * (U.PLANE_A + U.PLANE_B + U.PLANE_C) * 2;
const fakeGpu = () => ({ boxes: [], texture: () => ({}), write() {}, writeBox(t, data, box, level, layer) { this.boxes.push({ box, layer, n: data.length }); } });
const tileData = () => new Uint16Array(SIDE * SIDE * (U.PLANE_A + U.PLANE_B + U.PLANE_C));

test('a tile larger than the job goes up in bands of rows, on the card when its last row is', () => {
  const up = new U.TileUpload(META), gpu = fakeGpu();
  up.send(3, tileData(), undefined, 0);
  assert.equal(up.waits(3), true);
  let sent = 0, jobs = 0;
  while (up.waits(3)) { const n = up.sendBands(gpu, 5 * PER_ROW); assert.ok(n > 0 && n <= 5 * PER_ROW); sent += n; jobs++; assert.ok(jobs < 10); }
  assert.equal(jobs, 4, 'sixteen rows in jobs of five');
  assert.equal(sent, SIDE * PER_ROW);
  const rows = gpu.boxes.filter(b => b.box[0] === 0).reduce((n, b) => n + b.box[3], 0);
  assert.equal(rows, 3 * SIDE, 'every row of each of the three planes, once');
  assert.ok(gpu.boxes.every(b => b.layer === 3 && b.box[2] === SIDE));
  assert.equal(up.sendBands(gpu, 1e9), 0, 'nothing left to send');
});

test('a job smaller than a row still sends a row, and a large one sends several tiles', () => {
  const up = new U.TileUpload(META), gpu = fakeGpu();
  up.send(0, tileData(), undefined, 0); up.send(1, tileData(), undefined, 0); up.send(2, tileData(), undefined, 0);
  assert.equal(up.sendBands(gpu, 1), PER_ROW);
  assert.equal(up.waits(0), true);
  up.sendBands(gpu, 2 * SIDE * PER_ROW);
  assert.equal(up.waits(0) || up.waits(1), false, 'two tiles whole');
  assert.equal(up.waits(2), true);
});

test('the atlases are made with every layer written once, before the first tile is', () => {
  const up = new U.TileUpload(META), written = [], gpu = { ...fakeGpu(), texture: label => ({ label, n: written.length }), write(t, data, level, layer) { written.push({ t, layer, zero: data.every(v => v === 0) }); } };
  up.send(2, tileData(), undefined, 0);
  up.sendBands(gpu, 1e9);
  const layers = new Map();
  for (const w of written.filter(w => w.layer !== undefined)) layers.set(w.t, (layers.get(w.t) ?? 0) + 1);
  assert.equal(layers.size, 3, 'the three atlases');
  assert.ok([...layers.values()].every(n => n === U.MOST_TILES), 'each layer once');
  assert.ok(written.filter(w => w.layer !== undefined).every(w => w.zero));
  const before = written.length;
  up.sendBands(gpu, 1e9);
  assert.equal(written.length, before, 'made once');
});
