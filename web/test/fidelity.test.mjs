import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { pixelMetrics } from '../look/fidelity-metrics.mjs';

test('a small local change is counted even on a large unchanged image', () => {
  const width = 32, height = 32, a = new Uint8Array(width * height * 4), b = a.slice();
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) b[4 * (y * width + x)] = 20;
  assert.deepEqual(pixelMetrics(a, b, width, height), { changed: 256, pixels: 1024, max: 20, mean: 5, tileMax: 20 });
  assert.throws(() => pixelMetrics(a, b.subarray(1), width, height), /sizes differ/);
});

test('comparison rejects a capture of the same rendered build', async () => {
  const { checkManifests } = await import('../look/fidelity-manifest.mjs');
  const a = { world: 'world', build: 'a'.repeat(64) };
  assert.throws(() => checkManifests(a, a), /same rendered build/);
  assert.doesNotThrow(() => checkManifests(a, { ...a, build: 'b'.repeat(64) }));
  assert.throws(() => checkManifests(a, { world: 'other', build: 'b'.repeat(64) }), /settings or saved world differ/);
});
