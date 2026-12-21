import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { changedBoxes } = new Function(`${plain('texture-changes')}\nreturn { changedBoxes };`)();

test('changed texels are bounded separately in both frames', () => {
  const a = new Uint16Array(4 * 4 * 3 * 2), b = a.slice();
  assert.deepEqual(changedBoxes(a, b, 4, 3), []);
  b[4 * (1 * 4 + 2) + 3] = 1;
  b[4 * (2 * 4 + 3)] = 2;
  b[4 * (3 * 4 + 1) + 1] = 3;
  assert.deepEqual(changedBoxes(a, b, 4, 3), [[2, 1, 2, 2], [1, 3, 1, 1]]);
});
test('table changes bound both frames, including a removed value', () => {
  const a = new Float32Array(4 * 3 * 2 * 2), b = a.slice();
  a[4 * (2 * 3 + 1)] = 4;
  b[4 * (1 * 3 + 2) + 1] = 2;
  assert.deepEqual(changedBoxes(a, b, 3, 2), [[2, 1, 1, 1], [1, 2, 1, 1]]);
  assert.deepEqual(changedBoxes(b, b, 3, 2), []);
});

test('a retired array reuses its restoration copy, touches only changed layers and leaves active versions intact', () => {
  const Uploads = new Function(`${plain('texture-changes')}\nreturn FieldUploads;`)();
  const writes = [], dropped = [], gpu = {
    texture: (_, w, h, format, layers) => ({ w, h, format, layers }),
    write(t, data) { t.restore = data; writes.push('full'); },
    writeBox(t, data, box, level, layer) { writes.push({ data: [...data], box, layer }); },
    drop(t) { dropped.push(t); },
  };
  const fields = new Uploads('cover', 'rgba16float');
  const a = new Uint16Array(4 * 4 * 3 * 2);
  const first = fields.write(gpu, 4, 3, a, 2);
  a[4] = 1;
  const second = fields.write(gpu, 4, 3, a, 2);
  assert.equal(first.restore[4], 0);
  fields.retire(gpu, first);
  fields.trim(gpu, 1);
  a[4] = 0;
  a[4 * (4 * 4 + 1) + 1] = 2;
  const third = fields.write(gpu, 4, 3, a, 2);
  assert.equal(third, first);
  assert.deepEqual(third.restore, a);
  assert.equal(second.restore[4], 1);
  assert.deepEqual(writes, ['full', 'full', { layer: 1, box: [1, 1, 1, 1], data: [0, 2, 0, 0] }]);
  fields.retire(gpu, second);
  fields.retire(gpu, third);
  fields.trim(gpu, 0);
  assert.deepEqual(dropped, [second, third]);
});

test('equal active fields share ownership without changing their restoration copy', () => {
  const Uploads = new Function(`${plain('texture-changes')}\nreturn FieldUploads;`)();
  const writes = [], dropped = [], gpu = {
    texture: (_, w, h, format, layers) => ({ w, h, format, layers }),
    write(t, data) { t.restore = data; writes.push(t); },
    writeBox() { assert.fail('active texture must not be updated'); },
    drop(t) { dropped.push(t); },
  };
  const fields = new Uploads('land', 'rgba32float');
  const backing = new Uint32Array([99, 0x7fc00001, 0x80000000, 1, 2, 99]);
  const data = new Float32Array(backing.buffer, 4, 4);
  const first = fields.write(gpu, 1, 1, data, 1, 1);
  const same = fields.write(gpu, 1, 1, data.slice(), 1, 1);
  assert.equal(same, first);
  assert.equal(writes.length, 1);
  const other = new Uint32Array(backing.slice(1, 5));
  other[0] = 0x7fc00002;
  const nan = fields.write(gpu, 1, 1, new Float32Array(other.buffer), 1, 1);
  other[0] = 0x7fc00001; other[1] = 0;
  const zero = fields.write(gpu, 1, 1, new Float32Array(other.buffer), 1, 1);
  assert.notEqual(nan, first);
  assert.notEqual(zero, first);
  const layout = fields.write(gpu, 1, 1, data, 1, 2);
  assert.notEqual(layout, first);
  fields.retire(gpu, first);
  fields.trim(gpu, 2);
  assert.deepEqual(dropped, []);
  assert.equal(fields.write(gpu, 1, 1, data, 1, 1), first);
  fields.retire(gpu, first);
  fields.retire(gpu, first);
  fields.trim(gpu, 1);
  assert.equal(fields.write(gpu, 1, 1, data, 1, 1), first);
  assert.deepEqual([...new Uint32Array(first.restore.buffer)], [...backing.slice(1, 5)]);
  for (const t of [first, nan, zero, layout]) fields.retire(gpu, t);
  fields.trim(gpu, 0);
  assert.equal(new Set(dropped).size, 4);
  assert.equal(dropped.length, 4);
});

test('retired float fields upload changed bits and preserve them for restoration', () => {
  const Uploads = new Function(`${plain('texture-changes')}\nreturn FieldUploads;`)();
  const writes = [], gpu = {
    texture: (_, w, h, format, layers) => ({ w, h, format, layers }),
    write(t, data) { t.restore = data; writes.push('full'); },
    writeBox(t, data, box, level, layer) { writes.push({ bits: [...new Uint32Array(data.buffer, data.byteOffset, data.length)], box, layer }); },
    drop() {},
  };
  const fields = new Uploads('land', 'rgba32float');
  const bits = new Uint32Array(4 * 2 * 2 * 2);
  bits[0] = 0x7fc00001;
  const data = new Float32Array(bits.buffer);
  const first = fields.write(gpu, 2, 2, data, 2);
  fields.retire(gpu, first);
  bits[0] = 0x7fc00002; bits[1] = 0x80000000;
  assert.equal(fields.write(gpu, 2, 2, data, 2), first);
  assert.deepEqual(writes, ['full', { bits: [0x7fc00002, 0x80000000, 0, 0], box: [0, 0, 1, 1], layer: 0 }]);
  assert.deepEqual([...new Uint32Array(first.restore.buffer)], [...bits]);
  fields.retire(gpu, first);
  fields.trim(gpu, 0);
});

test('different dimensions, layers and absent data do not share', () => {
  const Uploads = new Function(`${plain('texture-changes')}\nreturn FieldUploads;`)();
  const gpu = {
    texture: (_, w, h, format, layers) => ({ w, h, format, layers }),
    write() {}, writeBox() {}, drop() {},
  };
  const fields = new Uploads('cover', 'rgba16float');
  const data = new Uint16Array(16);
  const first = fields.write(gpu, 2, 2, data);
  const dimensions = fields.write(gpu, 1, 4, data);
  const layers = fields.write(gpu, 2, 1, data, 2);
  const empty = fields.write(gpu, 2, 2, null);
  const emptyAgain = fields.write(gpu, 2, 2, null);
  assert.equal(new Set([first, dimensions, layers, empty, emptyAgain]).size, 5);
  for (const t of [first, dimensions, layers, empty, emptyAgain]) fields.retire(gpu, t);
  fields.trim(gpu, 0);
});
