import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';

// Load the pure TypeScript module without writing to the page's build directory.
const source = await readFile(new URL('../src/coast-route.ts', import.meta.url), 'utf8');
const { code } = await transform(source, { loader: 'ts', format: 'esm' });
const { COAST_SITES, COAST_ROUTE_DURATION_S, coastRoute } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

const centres = {
  shallow: [8.59375, 29.40625], shoal: [7.40625, 28.40625],
  land: [8.59, 29.3], deep: [8.60, 28.20],
};
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} != ${expected}`);

test('each selected site stays at its own square coordinates for the entire route', () => {
  assert.deepEqual(COAST_SITES, Object.keys(centres));
  for (const site of COAST_SITES) for (const t of [0, 5, 8, 12, 17, 100]) {
    const { x, y } = coastRoute(site, t);
    assert.deepEqual([x, y], centres[site]);
  }
});

test('holds all three scales and moves between them uniformly in log space', () => {
  for (const [t, scale] of [[-1, 1], [0, 1], [2.9, 1], [3, 1], [5, Math.sqrt(0.1)],
    [7, 0.1], [9.9, 0.1], [10, 0.1], [12, Math.sqrt(0.1 * 0.0125)],
    [14, 0.0125], [16.9, 0.0125], [17, 0.0125]]) near(coastRoute('shallow', t).mpp, scale);
});

test('completion follows the final hold and sampling is independent of call order', () => {
  assert.equal(COAST_ROUTE_DURATION_S, 17);
  assert.equal(coastRoute('deep', 16.999).done, false);
  assert.equal(coastRoute('deep', 17).done, true);
  assert.deepEqual(coastRoute('deep', 100), coastRoute('deep', 17));
  const before = coastRoute('shoal', 5);
  coastRoute('land', 12);
  coastRoute('shoal', 16);
  assert.deepEqual(coastRoute('shoal', 5), before);
  for (const t of [NaN, Infinity, -Infinity]) assert.throws(() => coastRoute('land', t), RangeError);
});
