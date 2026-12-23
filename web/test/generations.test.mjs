// The generations of what a month publishes (web/src/generations.ts). Run after `npx tsc -p .`: `node --test test/generations.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { Generations } = new Function(`${plain('generations')}\nreturn { Generations };`)();
const make = id => ({ id, table: `table${id}` });

test('a publish makes the next adoption a new generation, and an adoption with none between names the same', () => {
  const g = new Generations(), dropped = [];
  const first = g.adopt(make);
  assert.equal(g.adopt(make), first, 'nothing published since');
  g.published();
  const second = g.adopt(make);
  assert.equal(second, first + 1);
  assert.equal(g.adopt(make), second);
  assert.ok(g.get(first) && g.get(second), 'the generation a plate began on is alive while the new one is');
  assert.equal(g.get(first).table, `table${first}`, 'a publish between two slices of a plate leaves the plate its generation');
  g.release([second], x => dropped.push(x.id));
  assert.deepEqual(dropped, [first], 'the older is given up when the version that read it is not alive');
  assert.equal(g.get(first), null);
  assert.ok(g.get(second));
});

test('the generations of the shown and the pending version are kept, no more than those', () => {
  const g = new Generations();
  const shown = g.adopt(make);
  g.published();
  const pending = g.adopt(make);
  g.published();
  const latest = g.adopt(make);
  const dropped = [];
  g.release([shown, pending], x => dropped.push(x.id));
  assert.deepEqual(dropped, [latest], 'what no version reads is not kept');
  assert.ok(g.get(shown) && g.get(pending) && !g.get(latest));
});

test('a generation made from another is no publish\'s: the next adoption still names the latest published', () => {
  const g = new Generations();
  const published = g.adopt(make), made = g.derive(make);
  assert.ok(made > published);
  assert.equal(g.adopt(make), published);
  g.published();
  assert.ok(g.adopt(make) > made);
});
