// The Tsunami's waves on the page (web/src/god-wave.ts): each comes ashore once, however late the page looks at them.
// Run after `npx tsc -p .`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { WaveRun, toolEvents } = new Function('navigator', `${['seed', 'tool-events', 'god-wave'].map(plain).join('\n')}\nreturn { WaveRun, toolEvents };`)({});

test('a wave the page first looks at long after it came ashore still comes ashore, once', () => {
  const events = toolEvents(s => s), run = new WaveRun(4, events), shores = [];
  const front = { kind: 'front', radiusM: 500, run: { at: [1, 1], seaward: [1, 0], heightM: 10 } };
  run.launch({ stroke: 1, seed: 7 }, 0, front, 10, 2000, s => shores.push(s));
  assert.equal(run.live(60_000), false, 'the wave is over');
  run.live(70_000);
  assert.equal(shores.length, 1);
  assert.equal(run.comingAshore(), false);
});

test('a wave is one front event that shows while it rolls in and subsides', () => {
  const events = toolEvents(s => s), run = new WaveRun(4, events);
  run.launch({ stroke: 1, seed: 7 }, 0, { kind: 'front', radiusM: 500, run: { at: [1, 1], seaward: [1, 0], heightM: 10 } }, 10, 2000);
  const seen = t => { const n = []; events.each(t, e => n.push(e)); return n; };
  assert.equal(seen(2).length, 1);
  assert.equal(seen(2)[0].kind, 'front');
  assert.equal(seen(100).length, 0);
});
