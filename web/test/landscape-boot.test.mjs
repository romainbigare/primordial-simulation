import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

test('boot waits for a presented terrain frame but never waits for worker tiles', () => {
  let now = 0, shown = false, ended = false;
  const { BootWatch, SETTLED_MS } = new Function('performance', `${plain('boot-watch')}\nreturn { BootWatch, SETTLED_MS };`)({ now: () => now });
  const steps = [];
  const boot = { plantsGrow() {}, has: () => false, at() {}, wait(k) { steps.push(k); }, end() { ended = true; } };
  const watch = new BootWatch(boot, { landscapeShown: () => shown });
  const view = { world: { meta: { frames: [{ year: 20 }] } }, land: { tiles: {} }, drawing: {}, growing: false };
  watch.watch(view);
  view.land.tiles.rock = new Uint16Array(1);
  watch.watch(view);
  assert.deepEqual(steps, ['ground', 'picture']);
  shown = true;
  watch.watch(view);
  assert.equal(ended, false);
  now += SETTLED_MS;
  watch.watch(view);
  assert.equal(ended, true);
});
