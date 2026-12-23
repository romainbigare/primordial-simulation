// The standing water between two months (web/shaders/lib/course.wgsl `drained`): the depth drawn goes from the month
// before's to the latest's without a jump at either end and never rises, so a flood drains away and does not vanish.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plain } from './kit.mjs';

const source = readFileSync(new URL('../shaders/lib/course.wgsl', import.meta.url), 'utf8');
const number = name => Number(source.match(new RegExp(`const [^\\n]*\\b${name} = ([\\d.]+)`))[1]);
const body = source.match(/fn drained\([^)]*\) -> f32 \{\s*return ([^;]+);/)[1];
const run = new Function('a', 'b', 's', 'DRIED_M', 'course', 'mix', 'select', 'max', 'pow', `return ${body};`);
const mix = (a, b, s) => a + (b - a) * s, select = (no, yes, when) => (when ? yes : no);
const drained = (a, b, s) => run(a, b, s, number('DRIED_M'), { look: { y: 1 } }, mix, select, Math.max, Math.pow);

test('a standing sheet drains between two months with no jump and never rises', () => {
  const dried = number('DRIED_M');
  for (const [from, to] of [[3, 0.2], [0.4, 0.4], [2, 0], [0.06, 0]]) {
    const end = Math.max(to, dried);
    assert.ok(Math.abs(drained(from, to, 0) - from) < 1e-9, 'the month before at the start');
    assert.ok(Math.abs(drained(from, to, 1) - end) < 1e-9, 'the latest at the end');
    let last = from;
    for (let s = 0.01; s <= 1.0001; s += 0.01) {
      const d = drained(from, to, Math.min(s, 1));
      assert.ok(d <= last + 1e-12 && d >= end - 1e-12, `${from} to ${to} at ${s}`);
      assert.ok(last - d < 0.07 * from, 'no jump on the way');
      last = d;
    }
  }
  // (Under the depth a sample is taken to end at, no water is left to see: the program fades it from `WET_M` down to it.)
  assert.ok(dried < number('WET_M'));
});

test('in the standing liquid only the samples that hold it have been reached', () => {
  const { standingOf } = new Function(`${plain('layout')}\n${plain('canopy')}\n${plain('flood-state')}\nreturn { standingOf };`)();
  const f = standingOf([{ k: 0, stands: 1 }, { k: 11, stands: 2 }], [], 10);
  assert.deepEqual(Array.from({ length: f.w * f.h }, (_, i) => [f.data[4 * i], f.data[4 * i + 3]]),
    [[1, -Infinity], [0, NaN], [0, NaN], [2, -Infinity]]);
});
