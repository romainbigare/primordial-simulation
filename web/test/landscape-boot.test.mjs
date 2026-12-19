import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

test('boot waits for a complete terrain and canopy view after the world fields arrive', () => {
  let now = 0, whole = false, ended = false, lacking = 1;
  const { BootWatch, SETTLED_MS } = new Function('performance', `${plain('boot-watch')}\nreturn { BootWatch, SETTLED_MS };`)({ now: () => now });
  const steps = [];
  const boot = { plantsGrow() {}, has: () => false, at(k) { steps.push(k); }, wait(k) { steps.push(k); }, end() { ended = true; } };
  const watch = new BootWatch(boot, { programsMade: () => true, settled: () => whole });
  const tiles = { lacking: () => ({ lacking, wanted: 2 }), shownVersion: () => 1 };
  const view = { world: { meta: { frames: [{ year: 20 }] } }, land: { tiles }, drawing: {}, growing: false };
  watch.watch(view);
  tiles.rock = new Uint16Array(1);
  watch.watch(view);
  lacking = 0;
  watch.watch(view);
  assert.deepEqual(steps, ['ground', 'ground', 'picture']);
  whole = true;
  watch.watch(view);
  assert.equal(ended, false);
  now += SETTLED_MS;
  watch.watch(view);
  assert.equal(ended, true);
});
