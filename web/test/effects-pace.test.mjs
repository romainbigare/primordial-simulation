import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const code = readFileSync(new URL('../dist/.js/effects-pace.js', import.meta.url), 'utf8')
  .replace(/^import .*$/gm, '').replace(/^export /gm, '');
const EffectsPace = new Function('RENDER_FRAME_MS', `${code}\nreturn EffectsPace;`)(1000 / 60);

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
