// Which plates are drawn next, and how much of one a job draws (web/src/plate-queue.ts). Run after `npx tsc -p .`:
// `node --test test/plate-queue.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P, fieldOf, screenOf, worldOf } from './plate-kit.mjs';

const g = worldOf(32), [d0] = g.meta.depths, S = 400;
const sc = screenOf(10, 10, S), lv = P.levelsAt(g, S * 2);
const key = p => P.keyOf(p.depth, p.x, p.y);
const ready = () => true, ROOM = 1000;
/** The plates a view holds, each with every ancestor to the coarsest (what a close view at rest has drawn). */
const pyramidOf = (cells) => cells.flatMap(at => { const out = []; for (let p = at; p.depth >= d0; p = P.parentOf(p)) out.push(p); return out; });

test('the queue is in the order: rank, asset, each plate once', () => {
  const held = new Set([key({ depth: d0, x: 0, y: 0 }), key(P.cellsInView(g, sc, lv.fine)[0])]);
  const stale = [{ depth: lv.fine, x: 0, y: 0 }];
  const out = P.wants(g, sc, p => held.has(key(p)), ready, stale, ROOM);
  const order = ['rank', 'asset'], tiers = out.map(w => order.indexOf(w.why));
  assert.deepEqual(tiers, [...tiers].sort((a, b) => a - b));
  for (const why of order) assert.ok(out.some(w => w.why === why), why);
  assert.equal(new Set(out.map(w => key(w.at))).size, out.length);
  assert.ok(out.every(w => w.held === held.has(key(w.at))) && out.some(w => w.held), 'the held plates are named, so the caller keeps them');
});

test('the plates of rank are in the order of their keys', () => {
  const none = () => false, out = P.wants(g, sc, none, ready, [], ROOM).filter(w => w.why === 'rank'), keyOf = P.rankKeyOf(g, sc, none);
  const keys = out.map(w => keyOf(w.at));
  assert.ok(keys.every(k => k !== null));
  for (let i = 1; i < keys.length; i++) assert.ok(P.compareKeys(keys[i - 1], keys[i]) <= 0, `plate ${i}`);
});

test('from the root alone, the parent of the cells shown comes first, not the depths between, and each plate of a level before any of the next', () => {
  const root = P.cellsInView(g, sc, d0), held = new Set(root.map(key));
  const out = P.wants(g, sc, p => held.has(key(p)), ready, [], ROOM).filter(w => !w.held);
  assert.equal(out[0].at.depth, lv.fine - 1);
  const parents = out.filter(w => w.at.depth === lv.fine - 1).length, cells = out.filter(w => w.at.depth === lv.fine).length;
  assert.deepEqual(out.slice(0, parents + cells).map(w => w.at.depth), [...Array(parents).fill(lv.fine - 1), ...Array(cells).fill(lv.fine)]);
});

test('with nothing resident the screen lacks most at the parent of its cells: that is wanted first', () => {
  assert.equal(P.wants(g, sc, () => false, ready, [], ROOM)[0].at.depth, lv.fine - 1);
});

test('a plate whose ground is not ready is listed as not ready, and the rest still follow', () => {
  const out = P.wants(g, sc, () => false, p => p.depth === lv.fine - 1, [], ROOM);
  assert.ok(out.every(w => w.ready === (w.at.depth === lv.fine - 1)) && out.some(w => !w.ready));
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
  const at = { depth: d0, x: 0, y: 0 }, hand = { at, version: 2 }, want = (over = {}) => ({ at, why: 'rank', held: false, ready: true, version: 2, ...over });
  assert.equal(P.inHand(hand, [want()], [1, 2]), hand);
  assert.equal(P.inHand(hand, [], [2]), null, 'the view moved on');
  assert.equal(P.inHand(hand, [want({ ready: false })], [2]), null, 'its ground is gone');
  assert.equal(P.inHand(hand, [want({ held: true })], [2]), null, 'it is held already');
  assert.equal(P.inHand(hand, [want({ version: 3 })], [3]), null, 'its version is gone');
  assert.equal(P.inHand(null, [want()], [2]), null);
});

const inputs = (over = {}) => ({ kept: () => false, fresh: () => false, ready, stale: [], room: ROOM, mirror: null, ...over });
const screenPlates = () => { const slotOf = p => (P.cellsInView(g, sc, lv.fine).some(c => key(c) === key(p)) ? 1 : null); return P.mirrorOf(g, fieldOf(g, sc, slotOf).cells, slotOf); };

test('with no version pending every plate is drawn in place', () => {
  const out = P.queueFor(g, sc, inputs());
  assert.ok(out.every(q => !q.aside));
});

test('with a version pending only its plates are drawn, aside, whether the view moves or rests: its mirror first, then what the screen is to be; the version shown draws nothing new', () => {
  const mirror = screenPlates(), out = P.queueFor(g, sc, inputs({ kept: () => true, mirror, stale: [mirror[0]] }));
  assert.ok(out.every(q => q.aside));
  assert.deepEqual(out.slice(0, mirror.length).map(q => key(q.want.at)).sort(), mirror.map(key).sort(), 'the mirror comes first');
  assert.equal(new Set(out.map(q => key(q.want.at))).size, out.length, 'each plate once');
});

test('the mirror is in the order of rank, and a plate held of the version pending is named so', () => {
  const mirror = screenPlates(), held = new Set([key(mirror[0])]), out = P.queueFor(g, sc, inputs({ mirror, fresh: p => held.has(key(p)) }));
  const keyOf = P.rankKeyOf(g, sc, p => held.has(key(p)));
  for (let i = 1; i < mirror.length; i++) assert.ok(P.compareKeys(keyOf(out[i - 1].want.at), keyOf(out[i].want.at)) <= 0);
  assert.equal(out.find(q => key(q.want.at) === key(mirror[0])).want.held, true);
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

test('a pinch in never gives up a plate of less rank than the one it draws, and the cells in view keep their sources', () => {
  const store = new P.PlateStore(SLOTS), floor = base();
  let version = 1;
  const draw = (screen, queue) => {
    const rank = P.rankOf(g, screen, p => store.best(p) !== null), rankOf = p => (P.isBase(g, p) ? -1 : rank(p));
    for (const w of queue.filter(w => !w.held)) {
      const before = Array.from({ length: SLOTS }, (_, i) => store.slot(i)?.whole ? rankOf(store.slot(i).at) : null), slot = store.take(w.at, version, rankOf);
      if (slot === null) continue;
      if (before[slot] !== null) assert.ok(before[slot] >= rankOf(w.at), 'the plate given up has the most rank');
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
  assert.ok(final.filter(w => w.why === 'rank').slice(0, 20).every(w => w.held), 'the plates of least rank are held');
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
