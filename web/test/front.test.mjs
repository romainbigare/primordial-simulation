// The fire of a stroke waits for the frame that tells of it (web/src/front.ts). Run after `npx tsc -p .`: `node --test test/front.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { FireFront } = new Function('decode', `${plain('front')}\nreturn { FireFront };`)(w => w.data);

/** A world of three squares whose months since they burnt are `age`, a front on it, and what its fire played. */
function burning(age) {
  const world = { data: Uint8Array.from(age), index: new Map([['burnt_age', 0]]) }, played = [];
  const fire = { hold() {}, still() {}, undone() {}, play: (reached, strike) => played.push([[...reached], strike]) };
  return { world, played, front: new FireFront(fire, () => world) };
}

test('a burn plays with the first frame shown that is newer than its answer', () => {
  const { world, played, front } = burning([120, 120, 120]);
  front.burnt([0, 1], [0, 0], []);
  front.shown(world);
  assert.equal(played.length, 0, 'the frame held when the core answered does not tell of it');
  world.data = Uint8Array.from([0, 120, 120]);
  front.shown(world); front.shown(world);
  assert.deepEqual(played, [[[1, 0, 0], [0, 0]]], 'once, on the squares that burnt');
});

test('burns told of before a frame is shown all play, each with its own frame', () => {
  const { world, played, front } = burning([120, 120, 120]);
  front.burnt([0], [0, 0], []);
  world.data = Uint8Array.from([0, 120, 120]);
  front.burnt([1], [1, 0], []);
  front.shown(world);
  assert.equal(played.length, 1);
  world.data = Uint8Array.from([0, 0, 120]);
  front.shown(world);
  assert.deepEqual(played.map(p => p[1]), [[0, 0], [1, 0]]);
});

test('a burn undone before its frame is shown does not play', () => {
  const { world, played, front } = burning([120, 120, 120]);
  front.burnt([0], [0, 0], [], 50);
  front.undone();
  world.data = Uint8Array.from([120, 120, 120]);
  front.shown(world);
  assert.equal(played.length, 0);
});
