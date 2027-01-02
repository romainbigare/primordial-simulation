import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';

const built = buildSync({ entryPoints: [new URL('../src/ground-page.ts', import.meta.url).pathname], bundle: true, format: 'esm', platform: 'node', write: false });
const { Pages } = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`);
const meta = { size: 256, depths: [3, 5] }, map = { w: 32, h: 32, square_depth: 0 };
const key = (d, x, y) => d * 2 ** 40 + y * 2 ** 20 + x;
const tile = (layer) => ({ layer });

test('different subrectangles of the same tile window reuse one page', () => {
  const pages = new Pages(meta, map, new Map(), () => true);
  const rects = Array.from({ length: 8 }, (_, i) => [1 + i / 10, 1 + i / 10, 6 + i / 10, 6 + i / 10]);
  const builtPages = rects.map(rect => pages.for(5, rect, 0));
  assert.equal(new Set(builtPages).size, 1);
  assert.deepEqual(builtPages[0].window, [0, 0, 1, 1]);
});

test('tile edges, borders, map edges and depth select the exact page window', () => {
  const pages = new Pages(meta, map, new Map(), () => true);
  const first = pages.for(5, [0, 0, 7.99, 7.99], 0);
  assert.equal(pages.for(5, [-1, -1, 7, 7], 0), first);
  const border = pages.for(5, [0, 0, 8, 7.99], 0);
  assert.notEqual(border, first);
  assert.deepEqual(border.window, [0, 0, 2, 1]);
  const east = pages.for(5, [31, 1, 33, 7], 0);
  assert.deepEqual(east.window, [3, 0, 1, 1]);
  assert.equal(pages.for(5, [30, 2, 40, 6], 0), east);
  assert.notEqual(pages.for(5, [-2, 1, 1, 7], 0), east);
  assert.notEqual(pages.for(4, [0, 0, 7, 7], 0), first);
});

test('layout changes recheck usable layers for shared windows and keep unchanged pages', () => {
  const kept = new Map([[key(3, 0, 0), tile(1)]]);
  let usable = true;
  const pages = new Pages(meta, map, kept, k => k.layer !== 2 || usable);
  const first = pages.for(5, [1, 1, 6, 6], 0);
  kept.set(key(5, 3, 3), tile(3));
  assert.equal(pages.for(5, [2, 2, 7, 7], 1), first);
  kept.set(key(5, 0, 0), tile(2));
  const changed = pages.for(5, [2, 2, 7, 7], 2);
  assert.notEqual(changed, first);
  assert.equal(changed.data[4 * changed.across], 2);
  usable = false;
  const unavailable = pages.for(5, [1, 1, 6, 6], 3);
  assert.notEqual(unavailable, changed);
  assert.equal(unavailable.data[4 * unavailable.across], 1);
});

test('the page cache remains bounded by tile windows', () => {
  const pages = new Pages(meta, map, new Map(), () => true);
  const first = pages.for(5, [0, 0, 1, 1], 0);
  for (let i = 1; i <= 8; i++) pages.for(5, [(i % 4) * 8, Math.floor(i / 4) * 8, (i % 4) * 8 + 1, Math.floor(i / 4) * 8 + 1], 0);
  assert.notEqual(pages.for(5, [0, 0, 1, 1], 0), first);
});

test('each child reads the origin and depth of the resident tile with its layer', () => {
  const kept = new Map([[key(3, 0, 0), tile(1)], [key(4, 1, 0), tile(2)], [key(5, 3, 0), tile(3)]]);
  const pages = new Pages(meta, map, kept, () => true);
  const page = pages.for(5, [0, 0, 31, 31], 0);
  const at = (x, y) => [...page.data.slice(4 * (x + (y + 1) * page.across), 4 * (x + (y + 1) * page.across + 1))];
  assert.deepEqual(at(2, 0), [2, 4, 1, 0]);
  assert.deepEqual(at(3, 1), [2, 4, 1, 0]);
  assert.deepEqual(at(3, 0), [3, 5, 3, 0]);
  assert.deepEqual(at(3, 2), [1, 3, 0, 0]);
});
