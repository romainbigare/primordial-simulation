// A wet forest requires real warm, moist, tall, living canopy; its signal changes continuously.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const js = await build({ entryPoints: [new URL('../src/style.ts', import.meta.url).pathname], bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent' });
const { wetForestOpportunity: opportunity } = await import(`data:text/javascript;base64,${Buffer.from(js.outputFiles[0].text).toString('base64')}`);

test('opportunity requires warm wet living tall cover', () => {
  assert.equal(opportunity(300, 0.75, 12, 0.65), 1);
  assert.equal(opportunity(280, 0.75, 12, 0.65), 0);
  assert.equal(opportunity(300, 0, 12, 0.65), 0);
  assert.equal(opportunity(300, 0.75, 0, 0.65), 0);
  assert.equal(opportunity(300, 0.75, 12, 0), 0);
  assert.equal(opportunity(NaN, 1, 20, 1), 0);
});

test('thinning, drying and cooling reduce the same opportunity without adding cover', () => {
  const full = opportunity(300, 0.75, 12, 0.65);
  for (const less of [opportunity(292, 0.75, 12, 0.65), opportunity(300, 0.5, 12, 0.65),
    opportunity(300, 0.75, 7, 0.65), opportunity(300, 0.75, 12, 0.4)]) {
    assert.ok(less > 0 && less < full);
  }
});
