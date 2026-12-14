// Which plates are drawn next, and how much of one a job draws (web/src/plate-queue.ts). Run after `npx tsc -p .`:
// `node --test test/plate-queue.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P, screenOf, worldOf } from './plate-kit.mjs';

const g = worldOf(32), [d0] = g.meta.depths, S = 400, still = { vx: 0, vy: 0, zoom: 0 };
const sc = screenOf(10, 10, S), lv = P.levelsAt(g, S * 2);
const key = p => P.keyOf(p.depth, p.x, p.y);
const ready = () => true, ROOM = 1000;

test('the queue is in the order: cover, view, ahead, asset, each plate once', () => {
  const held = new Set([key({ depth: d0, x: 0, y: 0 }), key(P.cellsInView(g, sc, lv.fine)[0])]);
  const stale = [{ depth: lv.fine, x: 0, y: 0 }];
  const out = P.wants(g, sc, { vx: -2500, vy: 0, zoom: 0 }, p => held.has(key(p)), ready, stale, ROOM);
  const order = ['cover', 'view', 'ahead', 'asset'], tiers = out.map(w => order.indexOf(w.why));
  assert.deepEqual(tiers, [...tiers].sort((a, b) => a - b));
  for (const why of order) assert.ok(out.some(w => w.why === why), why);
  assert.equal(new Set(out.map(w => key(w.at))).size, out.length);
  assert.ok(out.every(w => w.held === held.has(key(w.at))) && out.some(w => w.held), 'the held plates are named, so the caller keeps them');
});

test('cover asks first for the parent of a cell whose source is two or more levels too soft (the root where it has none), nearest the middle first', () => {
  const held = new Set(P.pyramid(g, sc).filter(p => p.depth < lv.fine - 1).map(key));
  const out = P.wants(g, sc, still, p => held.has(key(p)), ready, [], ROOM), cover = out.filter(w => w.why === 'cover' && !w.held);
  assert.ok(cover.length > 0 && out[0].why === 'cover');
  assert.ok(cover.every(w => w.at.depth === lv.fine - 1));
  const d = w => { const [x0, y0, x1, y1] = P.squaresOfPlate(g, w.at); return Math.hypot((x0 + x1) / 2 - (10 + 195 / S), (y0 + y1) / 2 - (10 + 422 / S)); };
  assert.deepEqual(cover.map(d), [...cover.map(d)].sort((a, b) => a - b));
});

test('from the root alone, cover jumps to the parent of the cells shown, not through the depths between', () => {
  const root = P.cellsInView(g, sc, d0), held = new Set(root.map(key));
  const cover = P.wants(g, sc, still, p => held.has(key(p)), ready, [], ROOM).filter(w => w.why === 'cover' && !w.held);
  assert.ok(cover.length > 0 && cover.every(w => w.at.depth === lv.fine - 1));
});

test('with nothing resident the coarsest plate is wanted first', () => {
  assert.deepEqual(P.wants(g, sc, still, () => false, ready, [], ROOM)[0], { at: { depth: d0, x: 0, y: 0 }, why: 'cover', held: false, ready: true });
});

test('a plate whose ground is not ready is listed as not ready, and the rest still follow', () => {
  const out = P.wants(g, sc, still, () => false, p => p.depth === d0, [], ROOM);
  assert.equal(out[0].ready, true);
  assert.ok(out.slice(1).every(w => !w.ready) && out.length > 1);
});

test('the list stops at the room, keeping the order', () => {
  const full = P.wants(g, sc, still, () => false, ready, [], ROOM), cut = P.wants(g, sc, still, () => false, ready, [], 50);
  assert.deepEqual(cut, full.slice(0, 50));
});

test('ahead wants plates the camera reaches and view does not, only where it moves', () => {
  const held = new Set(P.pyramid(g, sc).map(key));
  const moving = P.wants(g, sc, { vx: -2500, vy: 0, zoom: 0 }, p => held.has(key(p)), ready, [], ROOM);
  assert.ok(moving.some(w => w.why === 'ahead' && !w.held));
  assert.ok(!P.wants(g, sc, still, p => held.has(key(p)), ready, [], ROOM).some(w => w.why === 'ahead'));
  const east = moving.filter(w => w.why === 'ahead').every(w => P.squaresOfPlate(g, w.at)[2] > 10 + 390 / S - 1);
  assert.ok(east, 'a pan to the west brings the plates east of the view');
});

test('a resident plate that is stale is wanted, not held, so it is drawn again', () => {
  const all = P.pyramid(g, sc), view = all.find(p => p.depth === lv.fine), stale = [view];
  const out = P.wants(g, sc, still, () => true, ready, stale, ROOM), w = out.find(v => key(v.at) === key(view));
  assert.equal(w.held, false);
  assert.ok(out.filter(v => key(v.at) !== key(view)).every(v => v.held));
});

test('a plate in hand that is no more wanted, or whose ground is not ready, or whose version is gone, is let go; else it is kept', () => {
  const at = { depth: d0, x: 0, y: 0 }, hand = { at, version: 2 }, want = (over = {}) => ({ at, why: 'view', held: false, ready: true, version: 2, ...over });
  assert.equal(P.inHand(hand, [want()], [1, 2]), hand);
  assert.equal(P.inHand(hand, [], [2]), null, 'the view moved on');
  assert.equal(P.inHand(hand, [want({ ready: false })], [2]), null, 'its ground is gone');
  assert.equal(P.inHand(hand, [want({ held: true })], [2]), null, 'it is held already');
  assert.equal(P.inHand(hand, [want({ version: 3 })], [3]), null, 'its version is gone');
  assert.equal(P.inHand(null, [want()], [2]), null);
});

const inputs = (over = {}) => ({ kept: () => false, fresh: () => false, ready, stale: [], room: ROOM, refreshing: false, rest: true, ...over });
const motionless = { vx: 0, vy: 0, zoom: 0 };

test('while the view moves, every plate is drawn in place of the version shown, though a version is being drawn: a month never stops the screen getting sharp', () => {
  const out = P.queueFor(g, sc, motionless, inputs({ refreshing: true, rest: false }));
  assert.ok(out.every(q => !q.aside));
  assert.ok(P.cellsInView(g, sc, lv.fine).every(at => out.some(q => key(q.want.at) === key(at))), 'the plates of the view are in the queue');
});

test('where the view rests and a version is being drawn, its plates are drawn aside and only the plates that cover are drawn in place', () => {
  const stale = [P.cellsInView(g, sc, lv.fine)[0]], out = P.queueFor(g, sc, motionless, inputs({ refreshing: true, kept: p => key(p) === key(stale[0]), stale }));
  assert.ok(out.filter(q => !q.aside).every(q => q.want.why !== 'reach'));
  assert.ok(out.some(q => !q.aside && q.want.why === 'cover'));
  assert.ok(P.cellsInView(g, sc, lv.fine).every(at => out.some(q => q.aside && key(q.want.at) === key(at))));
});

test('a plan made while the view moves is old once it rests, and one made at rest once it moves; a plan of another camera is old', () => {
  const plan = { sc, rest: false };
  assert.equal(P.planOld(plan, sc, false), false);
  assert.equal(P.planOld(plan, sc, true), true, 'it came to rest: the refresh and the plates behind are wanted now');
  assert.equal(P.planOld({ sc, rest: true }, sc, false), true);
  assert.equal(P.planOld(plan, { ...sc, cam: { ...sc.cam, ox: sc.cam.ox + 1 } }, false), true);
  assert.equal(P.planOld(null, sc, false), true);
});
