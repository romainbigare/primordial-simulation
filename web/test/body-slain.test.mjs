// The members whose places the bodies of a tool's dead are asked of (body-slain.ts): a few, drawn from a herd of any size.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const drawn = new Function(`${['seed', 'body-slain'].map(plain).join('\n')}\nreturn drawn;`)();

test('the bodies are drawn from the vanished members, each once, at a cost that does not grow with the herd', () => {
  const spans = [{ sx: 0, sy: 0, first: 5, count: 3e8 }, { sx: 1, sy: 0, first: 0, count: 1e8 }], reserved = new Set();
  const a = drawn(spans, 64, 7, 2, false, reserved), b = drawn(spans, 64, 7, 2, false, reserved);
  const keys = [...a, ...b].map(v => `${v.sx}:${v.rank}`);
  assert.equal(keys.length, 128);
  assert.equal(new Set(keys).size, 128, 'a member is never asked twice');
  assert.ok(a.every(v => v.rank >= (v.sx ? 0 : 5)) && a.some(v => v.sx === 1) && a.some(v => v.sx === 0));
  assert.equal(drawn([{ sx: 0, sy: 0, first: 4, count: 3 }], 64, 7, 2, false, new Set()).length, 3, 'all of a small herd');
});
