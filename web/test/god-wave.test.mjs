// The Tsunami's waves on the page (web/src/god-wave.ts): each comes ashore once, however late the page looks at them.
// Run after `npx tsc -p .`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { WaveRun } = new Function('navigator', `${plain('god-wave')}\nreturn { WaveRun };`)({});

test('a wave the page first looks at long after it came ashore still comes ashore, once', () => {
  const run = new WaveRun(4), shores = [];
  const front = { kind: 'front', radiusM: 500, run: { at: [1, 1], seaward: [1, 0], heightM: 10 } };
  run.launch(0, front, 10, 2000, s => shores.push(s));
  assert.equal(run.spec(60_000, 2000), null, 'the wave is over');
  run.spec(70_000, 2000);
  assert.equal(shores.length, 1);
  assert.equal(run.comingAshore(), false);
});
