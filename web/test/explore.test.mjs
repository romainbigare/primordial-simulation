import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { explorePlaces, FIELD, STANDS, TABLE_ROW } = new Function(`${['layout', 'paint', 'explore'].map(plain).join('\n')}\nreturn { explorePlaces, FIELD, STANDS, TABLE_ROW };`)();

function data() {
  const m = { w: 3, h: 2, globe: false, cell_m: 2000 }, n = m.w * m.h;
  const water = { wet: Uint8Array.from([0, 0, 1, 0, 0, 1]), sea: Uint8Array.from([0, 0, 1, 0, 0, 1]) };
  const t = { len: 2, of: Uint32Array.from([0, 1, 2, 3, 4, 5]), rows: new Float32Array(n * 2) };
  [0, 100, 3000, 600, 400, 0].forEach((v, i) => t.rows[i * t.len + TABLE_ROW.z] = v);
  [280, 290, 300, 280, 295, 300].forEach((v, i) => t.rows[i * t.len + TABLE_ROW.t] = v);
  const f = { ...m, data: new Float32Array(4 * n * (FIELD.leaves + 1)) };
  const set = (plane, i, value) => f.data[4 * (plane * n + i) + STANDS] = value;
  [0.95, 0.7, 1, 0.4, 0.5, 1].forEach((v, i) => set(FIELD.leaves, i, v));
  [1, 8, 30, 6, 20, 30].forEach((v, i) => set(FIELD.tall, i, v));
  return { m, water, t, f, set };
}

test('destinations respect water, leaf cover and height, and the coast spans the warmest shore', () => {
  const { m, water, t, f, set } = data();
  const places = explorePlaces(m, t, water, f);
  assert.deepEqual(places.map(p => p.label), ['Forest', 'Tall trees', 'High ground', 'Coast']);
  assert.deepEqual(places.map(p => [p.x, p.y]), [[1.5, 0.5], [1.5, 1.5], [0.5, 1.5], [2, 1.5]]);
  set(FIELD.leaves, 1, 0);
  assert.deepEqual(explorePlaces(m, t, water, f).map(p => p.label), ['Forest', 'High ground', 'Coast']);
});

test('absent landscapes are omitted and a globe coast wraps', () => {
  const { m, water, t } = data();
  t.rows.fill(0); water.sea.fill(0); water.wet.fill(0);
  assert.deepEqual(explorePlaces(m, t, water, null), []);
  m.globe = true; water.sea[2] = water.wet[2] = 1; t.rows[TABLE_ROW.t] = 300;
  const places = explorePlaces(m, t, water, null);
  assert.deepEqual(places.map(p => p.label), ['Coast']);
  assert.equal(places[0].x, 0);
});
