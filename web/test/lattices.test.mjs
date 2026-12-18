import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { K, LATTICES, marksOf } = new Function(`${['layout', 'earth', 'kind_row', 'lattices'].map(plain).join('\n')}
return { K, LATTICES, marksOf };`)();

function group(width, cover, closed) {
  const q = new Float32Array(Object.keys(K).length);
  q[K.height] = 2;
  q[K.width] = width;
  q[K.cover] = cover;
  q[K.perM2] = cover / (Math.PI / 4 * width ** 2);
  q[K.crown] = closed;
  return q;
}

test('each crown group keeps its own light interception across lattices', () => {
  const groups = [group(3, 0.8, 0.9), group(0.55, 0.2, 0.4)];
  const layers = LATTICES.map((_, l) => marksOf(groups, l, 1, 1));
  groups.forEach((q, i) => {
    const open = layers.reduce((a, layer) => a * (1 - layer[i].closes), 1);
    assert.ok(Math.abs(1 - open - q[K.cover] * q[K.crown]) < 1e-6);
  });
  assert.equal(layers.filter(layer => layer[1].chance > 0).length, 2);
});

test('a crown wider than the drawing reach cannot create extra plants', () => {
  for (const closed of [0, 0.9]) {
    const q = group(12, 0.6, closed);
    const marks = LATTICES.map((a, l) => marksOf([q], l, 1, 1)[0]);
    const density = marks.reduce((s, m, l) => s + m.chance / LATTICES[l] ** 2, 0);
    assert.ok(density > 0 && density <= q[K.perM2]);
    assert.ok(marks.every(m => m.closes <= m.covers && (closed || m.closes === 0)));
  }
});

test('size groups sharing a lattice fit one draw without losing foliage when their clumps can widen', () => {
  const groups = [group(2.5, 0.65, 0.55), group(2.5, 0.6, 0.7)];
  const marks = marksOf(groups, LATTICES.length - 1, 1, 0.8);
  assert.ok(Math.abs(marks[0].chance + marks[1].chance - 0.8) < 1e-6);
  marks.forEach((m, i) => assert.ok(Math.abs(m.closes - groups[i][K.cover] * groups[i][K.crown]) < 1e-6));
});

test('a mature crown within reach keeps its spread and stem count', () => {
  const tree = group(8, 0.35, 0.75);
  tree[K.height] = 26;
  const l = LATTICES.length - 1;
  const mark = marksOf([tree], l, 1, 1)[0];
  assert.ok(mark.width >= tree[K.width]);
  assert.ok(Math.abs(mark.chance / LATTICES[l] ** 2 - tree[K.perM2]) < 1e-8);
  assert.ok(Math.abs(mark.closes - tree[K.cover] * tree[K.crown]) < 1e-6);
});
