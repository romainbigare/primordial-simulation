import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const code = readFileSync(new URL('../dist/.js/effects-pace.js', import.meta.url), 'utf8')
  .replace(/^import .*$/gm, '').replace(/^export /gm, '');
const { EffectsPace, cloudLoadShare } = new Function('RENDER_FRAME_MS', `${code}\nreturn { EffectsPace, cloudLoadShare };`)(1000 / 60);

test('effects reduce quality under load and recover only after sustained timely frames', () => {
  const pace = new EffectsPace();
  assert.equal(pace.quality, 1);
  pace.landed(40);
  assert.equal(pace.quality, 0.5);
  pace.landed(40);
  assert.equal(pace.quality, 0);
  for (let i = 0; i < 59; i++) pace.landed(16);
  assert.equal(pace.quality, 0);
  pace.landed(16);
  assert.equal(pace.quality, 0.5);
  pace.landed(40);
  assert.equal(pace.quality, 0);
});


test('crowded clouds share the pixel budget only when frames are slow', () => {
  assert.equal(cloudLoadShare(1, 8), 1);
  assert.equal(cloudLoadShare(0, 3), 1);
  assert.equal(cloudLoadShare(0.5, 4), Math.SQRT1_2);
  assert.equal(cloudLoadShare(0, 8), 0.5);
  assert.ok(0.5 * cloudLoadShare(0, 8) < 0.75 * cloudLoadShare(0.5, 8));
});

test('wet, expired and falling-only showers reuse a clear texel without drawing clouds', async () => {
  const { plain } = await import('./kit.mjs');
  const BrushMeteor = new Function('spend', 'NEAR_RADII', 'CLOUD_NEAR_RATE', 'CLOUD_S',
    plain('brush-meteor') + '\nreturn BrushMeteor;')(() => {}, 2, 0.5, 8);
  const meteor = new BrushMeteor(), clears = [];
  const gpu = { texture: (_label, w, h) => ({ w, h }), pass: (texture, colour) => ({ end: () => clears.push({ texture, colour }) }) };
  const hit = { age: 1, strong: 1, wet: true, craterM: 300 };
  for (const landed of [[hit], [{ ...hit, wet: false, age: 90 }], []]) {
    meteor.prepare({ gpu, W: 780, H: 1350, mpp: 2 }, { landed });
  }
  assert.deepEqual(clears, [{ texture: { w: 1, h: 1 }, colour: [0, 0, 0, 0] }]);
});
