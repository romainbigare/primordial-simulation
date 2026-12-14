// Which plates are drawn next, and how much of one a job draws (web/src/plate-queue.ts). Run after `npx tsc -p .`:
// `node --test test/plate-queue.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P, screenOf, worldOf } from './plate-kit.mjs';

const g = worldOf(32), [d0] = g.meta.depths, S = 400;
const sc = screenOf(10, 10, S), lv = P.levelsAt(g, S * 2);
const key = p => P.keyOf(p.depth, p.x, p.y);
const ready = () => true, ROOM = 1000;
/** The plates a view holds, each with every ancestor to the coarsest (what a close view at rest has drawn). */
const pyramidOf = (cells) => cells.flatMap(at => { const out = []; for (let p = at; p.depth >= d0; p = P.parentOf(p)) out.push(p); return out; });

test('the queue is in the order: cover, reach, asset, each plate once', () => {
  const held = new Set([key({ depth: d0, x: 0, y: 0 }), key(P.cellsInView(g, sc, lv.fine)[0])]);
  const stale = [{ depth: lv.fine, x: 0, y: 0 }];
  const out = P.wants(g, sc, p => held.has(key(p)), ready, stale, ROOM);
  const order = ['cover', 'reach', 'asset'], tiers = out.map(w => order.indexOf(w.why));
  assert.deepEqual(tiers, [...tiers].sort((a, b) => a - b));
  for (const why of order) assert.ok(out.some(w => w.why === why), why);
  assert.equal(new Set(out.map(w => key(w.at))).size, out.length);
  assert.ok(out.every(w => w.held === held.has(key(w.at))) && out.some(w => w.held), 'the held plates are named, so the caller keeps them');
});

test('the plates of reach are in the order of their reach, and the screen shows from those of reach 0', () => {
  const out = P.wants(g, sc, () => true, ready, [], ROOM).filter(w => w.why === 'reach'), far = out.map(w => P.reach(g, sc, w.at));
  assert.deepEqual(far, [...far].sort((a, b) => a - b));
  const first = new Set(out.slice(0, far.filter(r => r === 0).length).map(w => key(w.at)));
  assert.ok(P.cellsInView(g, sc, lv.fine).every(at => first.has(key(at))), 'the plates of the depth shown come first');
  assert.ok(far.some(r => r > 1) && far.some(r => r === 0));
});

test('cover asks first for the parent of a cell whose source is two or more levels too soft (the root where it has none), nearest the middle first', () => {
  const held = new Set(pyramidOf(P.cellsInView(g, sc, lv.fine)).filter(p => p.depth < lv.fine - 1).map(key));
  const out = P.wants(g, sc, p => held.has(key(p)), ready, [], ROOM), cover = out.filter(w => w.why === 'cover' && !w.held);
  assert.ok(cover.length > 0 && out[0].why === 'cover');
  assert.ok(cover.every(w => w.at.depth === lv.fine - 1));
  const d = w => { const [x0, y0, x1, y1] = P.squaresOfPlate(g, w.at); return Math.hypot((x0 + x1) / 2 - (10 + 195 / S), (y0 + y1) / 2 - (10 + 422 / S)); };
  assert.deepEqual(cover.map(d), [...cover.map(d)].sort((a, b) => a - b));
});

test('from the root alone, cover jumps to the parent of the cells shown, not through the depths between', () => {
  const root = P.cellsInView(g, sc, d0), held = new Set(root.map(key));
  const cover = P.wants(g, sc, p => held.has(key(p)), ready, [], ROOM).filter(w => w.why === 'cover' && !w.held);
  assert.ok(cover.length > 0 && cover.every(w => w.at.depth === lv.fine - 1));
});

test('with nothing resident the coarsest plate is wanted first', () => {
  assert.deepEqual(P.wants(g, sc, () => false, ready, [], ROOM)[0], { at: { depth: d0, x: 0, y: 0 }, why: 'cover', held: false, ready: true });
});

test('a plate whose ground is not ready is listed as not ready, and the rest still follow', () => {
  const out = P.wants(g, sc, () => false, p => p.depth === d0, [], ROOM);
  assert.equal(out[0].ready, true);
  assert.ok(out.slice(1).every(w => !w.ready) && out.length > 1);
});

test('the list stops at the room, keeping the order', () => {
  const full = P.wants(g, sc, () => false, ready, [], ROOM), cut = P.wants(g, sc, () => false, ready, [], 50);
  assert.deepEqual(cut, full.slice(0, 50));
});

test('a resident plate that is stale is wanted, not held, so it is drawn again', () => {
  const view = P.cellsInView(g, sc, lv.fine)[0], stale = [view];
  const out = P.wants(g, sc, () => true, ready, stale, ROOM), w = out.find(v => key(v.at) === key(view));
  assert.equal(w.held, false);
  assert.ok(out.filter(v => key(v.at) !== key(view)).every(v => v.held));
});

test('a plate in hand that is no more wanted, or whose ground is not ready, or whose version is gone, is let go; else it is kept', () => {
  const at = { depth: d0, x: 0, y: 0 }, hand = { at, version: 2 }, want = (over = {}) => ({ at, why: 'reach', held: false, ready: true, version: 2, ...over });
  assert.equal(P.inHand(hand, [want()], [1, 2]), hand);
  assert.equal(P.inHand(hand, [], [2]), null, 'the view moved on');
  assert.equal(P.inHand(hand, [want({ ready: false })], [2]), null, 'its ground is gone');
  assert.equal(P.inHand(hand, [want({ held: true })], [2]), null, 'it is held already');
  assert.equal(P.inHand(hand, [want({ version: 3 })], [3]), null, 'its version is gone');
  assert.equal(P.inHand(null, [want()], [2]), null);
});

const inputs = (over = {}) => ({ kept: () => false, fresh: () => false, ready, stale: [], room: ROOM, mirror: null, ...over });
const screenPlates = () => P.mirrorOf(g, P.choose(g, sc, p => (P.cellsInView(g, sc, lv.fine).some(c => key(c) === key(p)) ? 1 : null)));

test('with no version pending every plate is drawn in place', () => {
  const out = P.queueFor(g, sc, inputs());
  assert.ok(out.every(q => !q.aside));
});

test('the version pending is drawn aside whether the view moves or rests, and the plates of the screen are drawn in place', () => {
  const mirror = screenPlates(), out = P.queueFor(g, sc, inputs({ kept: p => mirror.some(m => key(m) === key(p)), mirror }));
  assert.ok(mirror.every(at => out.some(q => q.aside && key(q.want.at) === key(at))), 'the mirror is in the queue, aside');
  assert.ok(out.some(q => !q.aside), 'plates of the version shown are wanted in place beside them');
});

test('a plate of the version shown comes before a plate of the version pending of the same reach, and the cover before every plate of the pending one', () => {
  const mirror = screenPlates(), out = P.queueFor(g, sc, inputs({ mirror })), far = q => (q.want.why === 'cover' ? -Infinity : P.reach(g, sc, q.want.at));
  const firstAside = out.findIndex(q => q.aside);
  assert.ok(out.slice(0, firstAside).every(q => !q.aside));
  for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) if (out[i].aside && !out[j].aside && out[j].want.why === 'reach') assert.ok(far(out[i]) < far(out[j]), 'a plate of the shown version of less or equal reach is never after one of the pending version of more');
  assert.ok(out.some(q => !q.aside && q.want.why === 'cover' && out.indexOf(q) < firstAside) || !out.some(q => q.want.why === 'cover'));
});

test('a plan is old where the camera or the size changed, and only then', () => {
  const plan = { sc };
  assert.equal(P.planOld(plan, sc), false);
  assert.equal(P.planOld(plan, { ...sc, cam: { ...sc.cam, ox: sc.cam.ox + 1 } }), true);
  assert.equal(P.planOld(plan, { ...sc, w: sc.w + 1 }), true);
  assert.equal(P.planOld(null, sc), true);
});

/** The camera of the screen `octaves` zoomed out about its middle. */
const zoomedOut = octaves => {
  const k = 2 ** octaves, cam = { s: S / k, ox: -10 * (S / k) + (390 / 2) * (1 - 1 / k), oy: -10 * (S / k) + (844 / 2) * (1 - 1 / k) };
  return P.screenAt(g, sc, cam, sc.w, sc.h);
};
/** The base: every plate of the coarsest depths whole. */
const base = () => { const out = []; for (let depth = d0; P.isBase(g, { depth, x: 0, y: 0 }); depth++) { const [nx, ny] = P.across(g.meta, g.map, depth); for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) out.push({ depth, x, y }); } return out; };
const SLOTS = 256;

test('from a close view at rest with 256 slots, a zoom out of any size shows no cell two or more levels soft, and needs no plate', () => {
  const floor = base(), kept = new Set([...floor, ...P.wants(g, sc, () => false, ready, [], SLOTS - floor.length).map(w => w.at)].map(key));
  assert.ok(kept.size <= SLOTS);
  for (let octaves = 0; octaves <= 10; octaves += 0.5) {
    const z = zoomedOut(octaves), c = P.cover(g, z, P.choose(g, z, p => (kept.has(key(p)) ? 1 : null)));
    assert.equal(c.uncoveredPx, 0, `${octaves} octaves out`);
    assert.equal(c.softPx[2] + c.softPx[3], 0, `${octaves} octaves out: two or more levels soft`);
  }
});

test('a pinch in never gives up a plate of less reach than the one it draws, and the cells in view keep their sources', () => {
  const store = new P.PlateStore(SLOTS), floor = base();
  let version = 1;
  const draw = (screen, queue) => {
    const reachOf = p => (P.isBase(g, p) ? -1 : P.reach(g, screen, p));
    for (const w of queue.filter(w => !w.held)) {
      const before = Array.from({ length: SLOTS }, (_, i) => store.slot(i)?.whole ? reachOf(store.slot(i).at) : null), slot = store.take(w.at, version, reachOf);
      if (slot === null) continue;
      if (before[slot] !== null) assert.ok(before[slot] >= reachOf(w.at), 'the plate given up has the most reach');
      store.whole(slot, w.at, version);
    }
  };
  for (const at of floor) store.whole(store.take(at, version, () => 0), at, version);
  for (let step = 0; step <= 40; step++) {
    const screen = zoomedOut(8 - step * 0.2), room = SLOTS - floor.length;
    const queue = P.wants(g, screen, p => store.best(p) !== null, ready, [], room);
    draw(screen, queue);
    const c = P.cover(g, screen, P.choose(g, screen, p => store.best(p)));
    assert.equal(c.uncoveredPx, 0, `step ${step}`);
  }
  const final = P.wants(g, zoomedOut(0), p => store.best(p) !== null, ready, [], SLOTS - floor.length);
  assert.ok(final.filter(w => w.why === 'reach').slice(0, 20).every(w => w.held), 'the plates nearest in reach are held');
});

test('the ground is asked in the order: the tiles of the view, those of the plates in the order of the queue, and last those of the view one level coarser and one finer', () => {
  const queue = P.wants(g, sc, () => false, ready, [], ROOM), marksM = 20, out = P.groundWanted(g, sc, queue, w => P.groundUnder(g, w.at, marksM)).map(key);
  assert.equal(new Set(out).size, out.length, 'each tile once');
  const under = (ats, m) => ats.flatMap(at => P.groundUnder(g, at, m)).map(key), uniq = ks => [...new Set(ks)];
  const view = uniq(under(P.cellsInView(g, sc, lv.fine), 0)), plates = uniq(under(queue.map(w => w.at), marksM)).filter(k => !view.includes(k));
  assert.deepEqual(out.slice(0, view.length), view, 'the view first');
  assert.deepEqual(out.slice(view.length, view.length + plates.length), plates, 'then the plates, in order');
  const known = new Set([...view, ...plates]), ring = uniq([...under(P.cellsInView(g, P.grownScreen(g, sc, 1), lv.fine - 1), 0), ...under(P.cellsInView(g, P.grownScreen(g, sc, -1), lv.fine + 1), 0)]).filter(k => !known.has(k));
  assert.ok(ring.length > 0, 'a zoom needs tiles that nothing asked');
  assert.deepEqual(out.slice(view.length + plates.length), ring, 'the tiles of a zoom out and a zoom in come last, the coarser first');
});
