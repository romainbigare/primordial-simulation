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
  c.swept([0, 0, 1, 1]); c.reset();
  assert.equal(c.tick(5000, 0), null, 'another world has nothing waiting');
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

test('what an edit changed waits for the publish of its tables, and again for one with the cover', () => {
  const c = new Catchup();
  c.note([9], true, 3000);
  assert.equal(c.tick(0, 0), null, 'the tables still hold the old rows');
  assert.equal(c.owes(), true);
  assert.equal(c.handDue(), false);
  c.publish(8, 8, false);
  const first = c.takeHand();
  assert.deepEqual([first.boxes, [...first.rows], first.fadeMs], [[[0, 0, 3, 3]], [9], 3000], 'the square and those its numbers are blended into');
  c.publish(8, 8, true);
  assert.deepEqual([...c.takeHand().rows], [9], 'told again with the cover');
  c.publish(8, 8, true);
  assert.equal(c.takeHand(), null);
});

test('a version of the whole map takes over what waits, and it comes back if that version is let go', () => {
  const c = new Catchup();
  c.swept([0, 0, 2, 2], [1]);
  c.whole();
  assert.equal(c.tick(0, 0), null);
  c.swept([20, 20, 22, 22], [7]);
  c.giveBack();
  const got = c.tick(0, 0);
  assert.deepEqual(got.boxes, [[20, 20, 22, 22], [0, 0, 2, 2]]);
  assert.deepEqual([...got.rows], [1, 7]);
});

test('what the hand did is taken at once, however lately events were drawn, and marks ask no fade', () => {
  const c = new Catchup();
  c.swept([0, 0, 1, 1]);
  assert.ok(c.tick(0, 400));
  c.swept([4, 4, 5, 5]);
  c.marked([30.2, 30.2, 30.4, 30.4], true);
  assert.equal(c.wait(1, 400), 0);
  const hand = c.takeHand();
  assert.deepEqual([hand.boxes, hand.fadeMs], [[[30.2, 30.2, 30.4, 30.4]], 0], 'the hand waits for nothing');
  assert.equal(c.tick(1, 400), null, 'events keep their pace');
  c.marked([8, 8, 9, 9], false);
  assert.ok(c.tick(800, 400).boxes.length > 0, 'a mark that wore away goes with the events');
});

test('a version of events that is let go gives back its own lot, and the hand keeps what came since', () => {
  const c = new Catchup();
  c.swept([0, 0, 2, 2], [1]);
  assert.ok(c.tick(0, 0));
  c.marked([20, 20, 21, 21], true);
  c.giveBack();
  assert.deepEqual(c.takeHand().boxes, [[20, 20, 21, 21]]);
  assert.deepEqual(c.tick(1000, 0).boxes, [[0, 0, 2, 2]]);
});

test('the squares of a flood\'s course laid wait with the events, at their pace', () => {
  const c = new Catchup();
  c.swept([0, 0, 1, 1]);
  assert.ok(c.tick(0, 0));
  c.note([9], false, 3000);
  c.publish(8, 8, true);
  assert.equal(c.handDue(), false);
  assert.equal(c.tick(100, 0), null);
  assert.equal(c.tick(250, 0).fadeMs, 3000);
});
