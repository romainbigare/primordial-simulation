import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';

const source = await readFile(new URL('../src/debug-screens.ts', import.meta.url), 'utf8');
const compiled = await transform(source, { loader: 'ts', format: 'esm' });
const { DebugScreens } = await import(`data:text/javascript;base64,${Buffer.from(compiled.code).toString('base64')}`);

test('completion peaks cover the window even when the oldest rows roll off', () => {
  const s = new DebugScreens();
  s.record(true);
  for (let i = 0; i < 15; i++) s.landed(i * 16.7, i ? 2.15 : 42, i ? null : 1, i ? 15 : 65);
  const a = s.take();
  assert.equal(a.completed, 15);
  assert.equal(a.peak_compose_ms, 42);
  assert.equal(a.peak_fence_ms, 65);
  assert.equal(a.screens_ms.length, 8);
  assert.deepEqual(a.screens_ms[0], [16.7, 2.2, null, 15]);
  s.landed(250, 5, 1, 20);
  assert.deepEqual(s.take(), { completed: 1, peak_compose_ms: 5, peak_fence_ms: 20, screens_ms: [[16.2, 5, 1, 20]] });
  assert.equal(a.screens_ms.length, 8);
});

test('only visible recording periods contribute to completion gaps', () => {
  const s = new DebugScreens();
  for (const now of [0, 5000]) {
    s.landed(now, 12, 1, 12);
    assert.equal(s.take().completed, 0);
    s.record(true);
    s.landed(now + 50, 10, 1, 29);
    assert.deepEqual(s.take().screens_ms, [[null, 10, 1, 29]]);
    s.record(false);
  }
});

test('breadcrumbs use completed screen times even when Debug is off', () => {
  const s = new DebugScreens(), samples = [];
  s.onBreadcrumb(sample => samples.push(sample));
  for (const now of [0, 250, 999, 1000, 2000]) s.landed(now, 2.14, null, 10.16);
  assert.deepEqual(samples, Array.from({ length: 3 }, () => ({ compose_ms: 2.1, submit_ms: null, fence_ms: 10.2 })));
  assert.equal(s.take().completed, 0);
});
