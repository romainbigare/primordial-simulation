import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

test('boot waits for a complete terrain and canopy view after the world fields arrive', () => {
  let now = 0, whole = false, ended = false, lacking = 1;
  const { BootWatch, SETTLED_MS } = new Function('performance', `${plain('boot-watch')}\nreturn { BootWatch, SETTLED_MS };`)({ now: () => now });
  const steps = [];
  const boot = { plantsGrow() {}, has: () => false, at(k) { steps.push(k); }, wait(k) { steps.push(k); }, end() { ended = true; } };
  const watch = new BootWatch(boot, { firstPictureWait: () => null, programsMade: () => true, settled: () => whole });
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

test('a slow first composition must reach the screen before the detail deadline can lift boot', () => {
  let now = 0, landed = false, ended = false, status;
  const { BootWatch, PICTURE_MOST_MS } = new Function('performance', `${plain('boot-watch')}
return { BootWatch, PICTURE_MOST_MS };`)({ now: () => now });
  const boot = { plantsGrow() {}, has: () => false, wait(k, ms, note) { status = note; }, end() { ended = true; } };
  const map = { firstPictureWait: () => landed ? null : 'Drawing terrain', programsMade: () => true, settled: () => false };
  const watch = new BootWatch(boot, map);
  const view = { world: { meta: { frames: [{ year: 20 }] } }, drawing: {}, growing: false };
  watch.watch(view);
  now += PICTURE_MOST_MS + 1;
  watch.watch(view);
  assert.equal(status, 'Drawing terrain');
  assert.equal(ended, false);
  landed = true;
  watch.watch(view);
  assert.equal(ended, true);
});
