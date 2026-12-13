// The ground's catch-up (web/src/ground-catchup.ts). Run after `npx tsc -p .`: `node --test test/ground-catchup.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { Catchup } = new Function(`${['layout', 'ground-types', 'plate-grid', 'ground-catchup'].map(plain).join('\n')}\nreturn { Catchup };`)();

test('squares swept are caught up at most four times a second, merged into one box', () => {
  const c = new Catchup(), got = [];
  for (let ms = 0; ms < 2000; ms += 16) {
    c.swept([ms / 16, 0, ms / 16 + 1, 1]);
    const box = c.tick(ms, 0);
    if (box) got.push([ms, box]);
  }
  assert.ok(got.length > 0 && got.length <= 8, `${got.length} catch-ups in two seconds`);
  assert.deepEqual(got[1][1], [got[0][0] / 16 + 1, 0, got[1][0] / 16 + 1, 1], 'what was swept between two catch-ups is one box');
  assert.ok(got.every(([ms], i) => i === 0 || ms - got[i - 1][0] >= 250));
});

test('a card slow to draw a screenful of plates is caught up no oftener than twice that time, and none swept is none caught up', () => {
  const c = new Catchup();
  assert.equal(c.tick(0, 0), null);
  c.swept([0, 0, 2, 2]);
  assert.deepEqual(c.tick(1000, 400), [0, 0, 2, 2]);
  c.swept([1, 1, 3, 3]);
  assert.equal(c.tick(1500, 400), null, 'less than twice 400 ms after the last');
  assert.equal(c.wait(1500, 400), 300);
  assert.deepEqual(c.tick(1800, 400), [1, 1, 3, 3]);
  c.swept([0, 0, 1, 1]); c.clear();
  assert.equal(c.tick(5000, 0), null, 'a version that draws every plate takes what was swept');
});
