// Which plates are drawn next, and how much of one a job draws (web/src/plate-queue.ts). Run after `npx tsc -p .`:
// `node --test test/plate-queue.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P, screenOf, worldOf } from './plate-kit.mjs';

const g = worldOf(32), [d0] = g.meta.depths, S = 400, still = { vx: 0, vy: 0, zoom: 0 };
const sc = screenOf(10, 10, S), lv = P.levelsAt(g, S * 2);
const key = p => P.keyOf(p.depth, p.x, p.y);
const ready = () => true;

test('the queue is in the order: cover, view, ahead, ring, asset, each plate once', () => {
  const held = new Set([key({ depth: d0, x: 0, y: 0 })]);
  const stale = [{ depth: lv.fine, x: 0, y: 0 }];
  const out = P.wants(g, sc, { vx: -2500, vy: 0, zoom: 0 }, p => held.has(key(p)), ready, stale);
  const order = ['cover', 'view', 'ahead', 'ring', 'asset'], tiers = out.map(w => order.indexOf(w.why));
  assert.deepEqual(tiers, [...tiers].sort((a, b) => a - b));
  for (const why of order) assert.ok(out.some(w => w.why === why), why);
  assert.equal(new Set(out.map(w => key(w.at))).size, out.length);
  assert.ok(out.every(w => !held.has(key(w.at))));
});

test('cover asks first for the plate one level better than a source two or more levels too soft, nearest the middle first', () => {
  const held = new Set(P.pyramid(g, sc).filter(p => p.depth < lv.fine - 1).map(key));
  const out = P.wants(g, sc, still, p => held.has(key(p)), ready, []), cover = out.filter(w => w.why === 'cover');
  assert.ok(cover.length > 0 && out[0].why === 'cover');
  assert.ok(cover.every(w => w.at.depth === lv.fine - 1));
  const d = w => { const [x0, y0, x1, y1] = P.squaresOfPlate(g, w.at); return Math.hypot((x0 + x1) / 2 - (10 + 195 / S), (y0 + y1) / 2 - (10 + 422 / S)); };
  assert.deepEqual(cover.map(d), [...cover.map(d)].sort((a, b) => a - b));
});

test('with nothing resident the coarsest plate is wanted first', () => {
  assert.deepEqual(P.wants(g, sc, still, () => false, ready, [])[0], { at: { depth: d0, x: 0, y: 0 }, why: 'cover', ready: true });
});

test('a plate whose ground is not ready is listed as not ready, and the rest still follow', () => {
  const out = P.wants(g, sc, still, () => false, p => p.depth === d0, []);
  assert.equal(out[0].ready, true);
  assert.ok(out.slice(1).every(w => !w.ready) && out.length > 1);
});

test('ahead wants plates the camera reaches and view does not, only where it moves', () => {
  const held = new Set(P.pyramid(g, sc).map(key));
  const moving = P.wants(g, sc, { vx: -2500, vy: 0, zoom: 0 }, p => held.has(key(p)), ready, []);
  assert.ok(moving.some(w => w.why === 'ahead'));
  assert.ok(!P.wants(g, sc, still, p => held.has(key(p)), ready, []).some(w => w.why === 'ahead'));
  const east = moving.filter(w => w.why === 'ahead').every(w => P.squaresOfPlate(g, w.at)[2] > 10 + 390 / S - 1);
  assert.ok(east, 'a pan to the west brings the plates east of the view');
});

test('the budget grows by 1.25 when a job lands in time, halves when not, and never falls below 8 rows', () => {
  const b = new P.Budget(), px = 1e6;
  b.slicePx(10, true); b.sent(px, 10, 0); b.landed(1);
  assert.equal(b.slicePx(10, true), px * 1.25);
  b.sent(px * 1.25, 10, 1); b.landed(3);
  assert.equal(b.slicePx(10, true), px * 1.25 * 0.5);
  for (let f = 0; f < 40; f++) { b.sent(b.slicePx(10, true), 10, 10 + 10 * f); b.landed(15 + 10 * f); }
  assert.equal(b.slicePx(10, true), 8 * P.PLATE_SIDE);
});

test('at rest a job may take two frames, and each depth and mode keeps its own size', () => {
  const b = new P.Budget(), px = 1e6;
  b.slicePx(10, false); b.sent(px, 10, 0); b.landed(2);
  assert.equal(b.slicePx(10, false), px * 1.25);
  b.sent(px, 10, 5); b.landed(7);
  b.slicePx(10, true); b.sent(px, 10, 8); b.landed(11);
  assert.equal(b.slicePx(10, false), px * 1.25, 'moving did not change the size at rest');
  assert.equal(b.slicePx(10, true), px * 0.5);
  assert.equal(b.slicePx(9, true), px * 0.5, 'a depth not met yet starts from the last size');
});

test('a depth that costs more takes more time for the same pixels', () => {
  const b = new P.Budget();
  b.sent(1e6, 12, 0); b.landed(4);
  b.sent(1e6, 8, 5); b.landed(6);
  assert.ok(b.screenMs(12, 1e6) > b.screenMs(8, 1e6) && b.screenMs(8, 1e6) > 0);
});
