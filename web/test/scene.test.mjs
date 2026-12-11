// The scene clock (web/src/scene-clock.ts) and its table of speeds (gear-law.ts). Run after `npx tsc -p .`:
// `node --test test/scene.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const law = new Function(`${['data', 'gear-law'].map(plain).join('\n')}\nreturn { SCENE_SPEEDS, GEARS };`)();
const make = () => {
  const t = { ms: 1000, hidden: false, listeners: [] };
  const doc = { get hidden() { return t.hidden; }, addEventListener: (_, f) => t.listeners.push(f) };
  const perf = { now: () => t.ms };
  const { scene, SceneClock } = new Function('performance', 'document', `${plain('scene-clock')}\nreturn { scene, SceneClock };`)(perf, doc);
  return { t, scene, SceneClock, perf };
};

test('a gear has a speed of events, rising with it, 1 at real time', () => {
  assert.equal(law.SCENE_SPEEDS.length, law.GEARS.length);
  assert.equal(law.SCENE_SPEEDS[0], 1);
  assert.deepEqual(law.SCENE_SPEEDS, [1, 8, 16, 24, 32]);
});

test('the scene clock runs at the speed set and never goes back', () => {
  const { t, scene } = make();
  let last = scene.ms();
  for (const speed of [1, 8, 16, 1, 32, 8]) {
    scene.setSpeed(speed);
    for (let k = 0; k < 5; k++) { t.ms += 100; const now = scene.ms(); assert.ok(now >= last); last = now; }
  }
  const a = scene.ms(); scene.setSpeed(16); t.ms += 1000;
  assert.ok(Math.abs(scene.ms() - a - 16000) < 1e-9);
});

test('a gear change bends the clock and does not make it jump', () => {
  const { t, scene } = make();
  t.ms += 500;
  const before = scene.ms();
  scene.setSpeed(24);
  assert.equal(scene.ms(), before);
  t.ms += 100;
  assert.ok(Math.abs(scene.ms() - before - 2400) < 1e-9);
});

test('the scene clock stands still while the page is hidden, and goes on from where it stood', () => {
  const { t, scene } = make();
  scene.setSpeed(8);
  t.ms += 100;
  const at = scene.ms();
  t.hidden = true; scene.hide(true);
  t.ms += 5000;
  assert.equal(scene.ms(), at);
  scene.setSpeed(16);
  assert.equal(scene.ms(), at);
  t.hidden = false; scene.hide(false);
  assert.equal(scene.ms(), at);
  t.ms += 10;
  assert.ok(Math.abs(scene.ms() - at - 160) < 1e-9);
});

test('two readers at one moment get one time, and a later moment is projected by the speed', () => {
  const { t, scene } = make();
  scene.setSpeed(16);
  t.ms += 321;
  assert.equal(scene.ms(), scene.ms());
  assert.ok(Math.abs(scene.of(t.ms + 50) - scene.ms() - 800) < 1e-9);
});
