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
  assert.deepEqual(COAST_SITES, [...Object.keys(centres), 'east', 'southwest', 'near-shore']);
  for (const site of Object.keys(centres)) for (const t of [0, 5, 8, 12, 17, 100]) {
    const { x, y } = coastRoute(site, t);
    assert.deepEqual([x, y], centres[site]);
  }
});

test('southwest pinches keep their focal point at both replay speeds', () => {
  const start = [7.203, 28.451], anchor = [7.177, 28.482], initial = 2000 / 4527.46;
  for (const [speed, duration] of [['quick', 0.6], ['slow', 4]]) {
    for (const site of ['southwest', 'near-shore']) {
      const first = coastRoute(site, 0, speed);
      near(first.x, start[0]); near(first.y, start[1]); near(first.mpp, initial);
      for (const share of [0, 0.5, 1]) {
        const view = coastRoute(site, 3 + duration * share, speed);
        const focal = site === 'southwest' ? start : anchor;
        near((view.x - focal[0]) / view.mpp, (start[0] - focal[0]) / initial);
        near((view.y - focal[1]) / view.mpp, (start[1] - focal[1]) / initial);
      }
      near(coastRoute(site, 3 + duration, speed).mpp, 0.0125);
      assert.equal(coastRoute(site, 6 + duration - 0.001, speed).done, false);
      assert.equal(coastRoute(site, 6 + duration, speed).done, true);
    }
  }
});

test('east reproduces each sampled centre and scale', () => {
  const samples = [
    [0, 27.238, 18.089, 37.74], [1.004, 28.7045, 19.2735, 397.07],
    [2.008, 28.774, 19.413, 2068.15], [3.013, 28.774, 19.413, 2068.15],
    [4.016, 28.774, 19.413, 2068.15], [5.020, 28.734, 19.4255, 6161.05],
    [6.033, 28.7305, 19.425, 7381.85], [7.047, 28.7305, 19.425, 7381.85],
    [8.048, 28.7305, 19.425, 7381.85], [9.081, 28.7015, 19.4235, 7381.85],
    [10.113, 28.7, 19.4155, 11339.52],
  ];
  for (const [t, x, y, pxPerSquare] of samples) {
    assert.deepEqual(coastRoute('east', t), { x, y, mpp: 2000 / pxPerSquare, done: false });
  }
});

test('east interpolates centres and logarithmic scales, including pans and holds', () => {
  const zoom = coastRoute('east', 0.502);
  near(zoom.x, 27.97125);
  near(zoom.y, 18.68125);
  near(zoom.mpp, 2000 / Math.sqrt(37.74 * 397.07));
  const pan = coastRoute('east', (8.048 + 9.081) / 2);
  near(pan.x, 28.716);
  near(pan.y, 19.42425);
  assert.equal(pan.mpp, 2000 / 7381.85);
  for (const t of [2.008, 2.5, 3.013, 3.5, 4.016]) {
    assert.deepEqual(coastRoute('east', t), { x: 28.774, y: 19.413, mpp: 2000 / 2068.15, done: false });
  }
  assert.deepEqual(coastRoute('east', -1), coastRoute('east', 0));
  const end = coastRoute('east', 10.113);
  assert.deepEqual(coastRoute('east', 13.112), end);
  assert.deepEqual(coastRoute('east', 13.113), { ...end, done: true });
  assert.deepEqual(coastRoute('east', 100), { ...end, done: true });
  for (const t of [NaN, Infinity, -Infinity]) assert.throws(() => coastRoute('east', t), RangeError);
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
