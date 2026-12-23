// The ground's catch-up (web/src/ground-catchup.ts). Run after `npx tsc -p .`: `node --test test/ground-catchup.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { Catchup } = new Function(`${['layout', 'ground-types', 'plate-grid', 'map-version', 'ground-catchup'].map(plain).join('\n')}\nreturn { Catchup };`)();

test('places changed are asked for at most four times a second, what changed between two in one list of boxes', () => {
  const c = new Catchup(), got = [];
  for (let ms = 0; ms < 2000; ms += 16) {
    c.swept([ms / 16, 0, ms / 16 + 1, 1]);
    const places = c.tick(ms, 0);
    if (places) got.push([ms, places.boxes]);
  }
  assert.ok(got.length > 0 && got.length <= 8, `${got.length} versions of places in two seconds`);
  assert.deepEqual(got[1][1], [[got[0][0] / 16 + 1, 0, got[1][0] / 16 + 1, 1]], 'squares next to each other are one box');
  assert.ok(got.every(([ms], i) => i === 0 || ms - got[i - 1][0] >= 250));
});

test('a card slow to draw a screenful of plates is asked no oftener than twice that time, and nothing changed asks for none', () => {
  const c = new Catchup();
  assert.equal(c.tick(0, 0), null);
  c.swept([0, 0, 2, 2]);
  assert.deepEqual(c.tick(1000, 400).boxes, [[0, 0, 2, 2]]);
  c.swept([1, 1, 3, 3]);
  assert.equal(c.tick(1500, 400), null, 'less than twice 400 ms after the last');
  assert.equal(c.wait(1500, 400), 300);
  assert.deepEqual(c.tick(1800, 400).boxes, [[1, 1, 3, 3]]);
  c.swept([0, 0, 1, 1]); c.clear();
  assert.equal(c.tick(5000, 0), null, 'a version of the whole map takes what waited');
});

test('two places far apart are two boxes, each row is told once and the longest fade asked for holds', () => {
  const c = new Catchup();
  c.swept([0, 0, 3, 3], [5, 4], 3000); c.swept([40, 40, 43, 43], [9, 5]);
  const got = c.tick(0, 0);
  assert.deepEqual(got.boxes, [[0, 0, 3, 3], [40, 40, 43, 43]]);
  assert.deepEqual([...got.rows], [4, 5, 9]);
  assert.equal(got.fadeMs, 3000);
  for (let i = 0; i < 9; i++) c.swept([i * 20, 0, i * 20 + 1, 1]);
  assert.ok(c.tick(1000, 0).boxes.length <= 4, 'the list holds a few boxes');
});
