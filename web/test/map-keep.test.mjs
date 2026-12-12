// A view that rests after a move keeps the last picture moved where it shows it as sharp as a softer frame (web/src/map-policy.ts
// `keepsLast`). Run after `npx tsc -p .`: `node --test test/map-keep.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const keepsLast = new Function('FRAME_BUDGET_MS', 'between', `${plain('map-policy')}\nreturn keepsLast;`)(16, {});
const W = 400, SHARE = 0.5, DPR = 2, CELLS = 100;

/** A map of CELLS squares across; a picture drawn at `k` of its pixels a css pixel with the camera `from` (css px a
 * square, corner), shown with the camera `to`. */
const keeps = (k, from, to, share = SHARE) => {
  const pic = { t: { w: Math.round(W * k) }, x: -from.ox / from.s, y: -from.oy / from.s, w: W / from.s, h: W / from.s, look: 'a' };
  const st = { cam: to, w: CELLS, h: CELLS, cv: { clientWidth: W, clientHeight: W }, lookKey: () => 'a', drawnDpr: () => DPR, pace: { share, known: false, fullMs: 0 }, last: pic };
  return keepsLast(st, [to.ox]);
};
const cam = { s: 20, ox: -500, oy: -500 };

test('a pan keeps the last picture, sharp or soft, while it covers the view', () => {
  assert.equal(keeps(DPR, cam, { ...cam, ox: cam.ox - 20 }), true);
  assert.equal(keeps(DPR * SHARE, cam, { ...cam, ox: cam.ox - 20 }), true);
});

test('a pan that leaves much of the view bare draws a frame', () => {
  assert.equal(keeps(DPR, cam, { ...cam, ox: cam.ox - 250 }), false);
});

test('a small zoom in keeps a sharp picture, and draws a frame where the picture is soft', () => {
  const zoomed = { s: 22, ox: -550, oy: -550 };
  assert.equal(keeps(DPR, cam, zoomed), true);
  assert.equal(keeps(DPR * SHARE, cam, zoomed), false);
});

test('a big zoom in draws a frame', () => {
  assert.equal(keeps(DPR, cam, { s: 100, ox: -2700, oy: -2700 }), false);
});

test('a zoom out leaves the picture covering a part of the view only: a frame is drawn', () => {
  assert.equal(keeps(DPR, cam, { s: 10, ox: -250, oy: -250 }), false);
});

test('where the map is drawn at the screen\'s pixels, a frame is drawn', () => {
  assert.equal(keeps(DPR, cam, cam, 1), false);
});
