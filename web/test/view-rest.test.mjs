// The view's rest (web/src/view-rest.ts). Run after `npx tsc -p .`: `node --test test/view-rest.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { viewRest } = new Function(`${['view-rest'].map(plain).join('\n')}\nreturn { viewRest };`)();

test('a view that never moved rests; one that moved rests after the time asked', () => {
  const rest = viewRest();
  assert.equal(rest.rests(0, 600), true);
  rest.moved(1000);
  assert.equal(rest.rests(1000, 600), false);
  assert.equal(rest.rests(1599, 600), false);
  assert.equal(rest.rests(1600, 600), true);
  rest.moved(1500);
  assert.equal(rest.rests(1600, 600), false);
});
