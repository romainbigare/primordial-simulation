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
