// Which plates are drawn next, and how much of one a job draws (web/src/plate-queue.ts). Run after `npx tsc -p .`:
// `node --test test/plate-queue.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P, fieldOf, pathsOf, screenOf, worldOf } from './plate-kit.mjs';
import { plain } from './kit.mjs';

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

test('from the root alone, the plates come level by level: each plate of a depth before any of the next, the depth under the cells last', () => {
  const root = P.cellsInView(g, sc, d0), held = new Set(root.map(key)), keyOf = P.rankKeyOf(g, sc, p => held.has(key(p)));
  const out = P.wants(g, sc, p => held.has(key(p)), ready, [], ROOM).filter(w => !w.held && keyOf(w.at).lack > 0);
  assert.equal(out[0].at.depth, d0 + 1);
  const depths = out.map(w => w.at.depth);
  assert.deepEqual(depths, [...depths].sort((a, b) => a - b));
  assert.equal(depths.at(-1), lv.fine);
});

test('with nothing resident the screen lacks the same at every plate: the coarsest depth is wanted first', () => {
  assert.equal(P.wants(g, sc, () => false, ready, [], ROOM)[0].at.depth, d0);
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
const screenPlates = () => { const slotOf = pathsOf(g, sc, lv.fine, () => 1); return P.mirrorOf(g, fieldOf(g, sc, slotOf)); };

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

test('ground keeps live needs first and ranks shared version blockers ahead of other work', () => {
  const view = P.cellsInView(g, sc, lv.fine).flatMap(at => P.groundUnder(g, at, 0));
  const used = new Set(view.map(key));
  const tiles = [];
  for (let y = 0; y < 32 && tiles.length < 3; y++) for (let x = 0; x < 32 && tiles.length < 3; x++) {
    const t = { depth: lv.fine, x, y }; if (!used.has(key(t))) tiles.push(t);
  }
  assert.equal(tiles.length, 3);
  const plates = [0, 1, 2].map(x => ({ at: { depth: lv.fine, x, y: 0 } }));
  const deps = [[tiles[0], tiles[1]], [tiles[1]], [tiles[2]]];
  const result = P.groundWanted(g, sc, plates, w => deps[plates.indexOf(w)], () => 1, p => p.x === 1);
  const ordered = result.keys.map(key), first = [...new Set(view.map(key))];
  assert.deepEqual(ordered.slice(0, first.length), first);
  assert.ok(ordered.indexOf(key(tiles[1])) < ordered.indexOf(key(tiles[0])));
  assert.ok(ordered.indexOf(key(tiles[1])) < ordered.indexOf(key(tiles[2])));
});

test('worker order finishes a visible plate with one missing tile before starting an equally visible group', () => {
  const cells = P.cellsInView(g, sc, lv.fine);
  const full = cells.filter(at => P.areaOf(P.cellRect(g, sc, { at, copy: 0 })) === Math.max(...cells.map(at => P.areaOf(P.cellRect(g, sc, { at, copy: 0 })))));
  assert.ok(full.length >= 2);
  const [a, b, c, d] = [0, 1, 2, 3].map(x => ({ depth: lv.fine, x, y: 0 }));
  const demand = P.groundWanted(g, sc, full.slice(0, 2).map(at => ({ at })), w => w.at === full[0] ? [a, b] : [c, d]);
  const pinOrder = demand.keys.map(key);
  const work = demand.dispatch(demand.keys, t => key(t) === key(c));
  assert.ok(work.map(key).indexOf(key(d)) < work.map(key).indexOf(key(a)));
  assert.deepEqual(demand.keys.map(key), pinOrder);
  assert.deepEqual(new Set(work.map(key)), new Set(pinOrder.filter(k => k !== key(c))));
});

test('a pending version takes priority only for groups that can fit, with shared tiles made once', () => {
  const cells = P.cellsInView(g, sc, lv.fine);
  const [a, b, c, d] = [0, 1, 2, 3].map(x => ({ depth: lv.fine, x, y: 0 }));
  const demand = P.groundWanted(g, sc, cells.slice(0, 2).map(at => ({ at })), w => w.at === cells[0] ? [a, b] : [c, b], () => 1, p => p === cells[1]);
  assert.deepEqual(demand.dispatch([d, a, b, c], () => false), [b, c, a, d]);
  assert.deepEqual(demand.dispatch([d, a, b], () => false), [a, b, d]);
});

test('pending root dependencies precede live tiles and all mirror dependencies are urgent', () => {
  const live = P.cellsInView(g, sc, lv.fine).flatMap(at => P.groundUnder(g, at, 0));
  const root = { depth: d0, x: 0, y: 0 }, other = { depth: lv.fine, x: 1000, y: 1000 };
  const [a, b, c] = [0, 1, 2].map(x => ({ depth: 99, x, y: 0 }));
  const demand = P.groundWanted(g, sc, [other, root].map(at => ({ at })), w => w.at === root ? [a, b] : [b, c], () => 1, () => true);
  assert.deepEqual(demand.keys.slice(0, 2), [a, b]);
  assert.deepEqual(demand.urgent, new Set([a, b, c].map(key)));
  assert.deepEqual(demand.dispatch(demand.keys, () => false).slice(0, 2), [a, b]);
  assert.ok(live.every(t => demand.keys.some(k => key(k) === key(t))), 'live coverage stays pinned');
  assert.ok(demand.dispatch([live[0], a], () => false).some(t => key(t) === key(live[0])), 'a split root does not suppress live work');
  assert.equal(key(demand.dispatch([live[0], a], () => false)[0]), key(live[0]));
});

test('mirror dispatch finishes the last missing input before starting another group', () => {
  const plates = P.cellsInView(g, sc, lv.fine).slice(0, 2).map(at => ({ at }));
  const [a, b, c, d] = [0, 1, 2, 3].map(x => ({ depth: 99, x, y: 0 }));
  const demand = P.groundWanted(g, sc, plates, w => w === plates[0] ? [a, b] : [c, d], () => 1, () => true);
  const work = demand.dispatch([a, b, c, d], t => key(t) === key(c));
  assert.equal(key(work[0]), key(d));
  assert.deepEqual(demand.urgent, new Set([a, b, c, d].map(key)));
});

test('visible near-complete mirrors finish before unrelated live work, without losing live work', () => {
  const at = P.cellsInView(g, sc, lv.fine)[0];
  const live = [...new Map(P.cellsInView(g, sc, lv.fine).flatMap(p => P.groundUnder(g, p, 0)).map(t => [key(t), t])).values()];
  assert.ok(live.length > 2);
  const [a, b, held] = [0, 1, 2].map(x => ({ depth: 99, x, y: 0 }));
  const demand = P.groundWanted(g, sc, [{ at }], () => [a, b, held], () => 1, () => true);
  const work = demand.dispatch(demand.keys, t => key(t) === key(held));
  const order = work.map(key);
  assert.deepEqual(order.slice(0, 2), [key(a), key(b)]);
  assert.ok(live.every(t => order.includes(key(t))), 'live work remains queued');
  assert.ok([a, b].every(t => demand.urgent.has(key(t))), 'completion tiles are urgent for uploads');
  const split = demand.dispatch([...live, a], () => false).map(key);
  assert.equal(split[0], key(live[0]), 'a group missing an unadmitted input cannot pass live work');
});

test('a free worker refreshes mirror completion order after an input arrives', t => {
  const live = [...new Map(P.cellsInView(g, sc, lv.fine).flatMap(p => P.groundUnder(g, p, 0)).map(t => [key(t), t])).values()];
  assert.ok(live.length > 2);
  const [a, b] = [0, 1].map(x => ({ depth: 6, x, y: 0 }));
  const at = P.cellsInView(g, sc, lv.fine)[0];
  const demand = P.groundWanted(g, sc, [{ at }], () => [live[0], a, b], () => 1, () => true);
  const initial = demand.dispatch(demand.keys, () => false);
  assert.equal(key(initial[0]), key(live[0]));
  const oldFinish = Math.max(initial.findIndex(t => key(t) === key(a)), initial.findIndex(t => key(t) === key(b))) + 1;

  const source = plain('ground').replace(/^\{ NAV_DEPTH_STEPS, NAV_TILES \} from .*;$/m, '');
  const GroundTiles = new Function('keyOf', 'spend', 'pinKeys', 'lieOf', `${source}\nreturn GroundTiles;`)(P.keyOf, () => {}, () => new Set(), () => null);
  const GroundDispatch = new Function('keyOf', plain('ground-delivery') + '\nreturn GroundDispatch;')(P.keyOf);
  const ground = Object.create(GroundTiles.prototype), sent = [];
  const worker = { ready: true, busy: false, worker: { postMessage: m => sent.push(m) } };
  Object.assign(ground, {
    urgent: demand.urgent, fairDispatch: new GroundDispatch(), workers: [worker], demanded: demand.keys, dispatch: demand.dispatch, kept: new Map(), stale: new Set(), making: new Set(),
    free: demand.keys.map((_, i) => i), pinned: new Set(), views: 0, meta: g.meta, builds: { gen: 1, versionAt: () => 1 },
    delivery: { want() {}, since() {} }, nav: { next: () => null }, reader: { changed() {} }, send() {}, changed() {},
  });
  ground.requeue();
  for (let step = 0; step < oldFinish && sent.length > 0; step++) {
    const last = sent.at(-1), before = sent.length;
    worker.busy = false;
    ground.took(last.depth, last.x, last.y, new Uint16Array(), last.gen);
    assert.equal(sent.length, before + 1, 'the worker received its next job');
    if (sent.some(t => key(t) === key(a)) && sent.some(t => key(t) === key(b))) break;
  }
  assert.deepEqual(sent.slice(1, 3).map(key), [key(a), key(b)]);
  assert.ok(sent.length < oldFinish, `completion: ${sent.length} jobs instead of ${oldFinish}`);
  t.diagnostic(`single worker mirror inputs: ${oldFinish} jobs before, ${sent.length} after`);
  assert.deepEqual(new Set(demand.dispatch(demand.keys, t => ground.kept.has(key(t))).map(key)), new Set(demand.keys.filter(t => !ground.kept.has(key(t))).map(key)));

  let rankings = 0;
  Object.assign(ground, { demanded: [], dispatch: () => { rankings++; return []; }, queueChanged: true, oldest: () => null });
  worker.busy = false;
  ground.next(); ground.next(); ground.next();
  assert.equal(rankings, 1, 'idle navigation does not rerank unchanged ground');
});

test('completion priority favors one missing input and does not pass live work for offscreen mirrors', () => {
  const cells = P.cellsInView(g, sc, lv.fine), remote = { depth: lv.fine, x: 1000, y: 1000 };
  const plates = [cells[0], cells[1], remote].map(at => ({ at }));
  const [a, b, c, d, held] = [0, 1, 2, 3, 4].map(x => ({ depth: 99, x, y: 0 }));
  const demand = P.groundWanted(g, sc, plates, w => w === plates[0] ? [a, b] : w === plates[1] ? [c, held] : [d], () => 1, () => true);
  const work = demand.dispatch(demand.keys, t => key(t) === key(held)).map(key);
  const live = P.cellsInView(g, sc, lv.fine).flatMap(at => P.groundUnder(g, at, 0));
  assert.equal(work[0], key(c));
  assert.ok(work.indexOf(key(a)) < work.indexOf(key(live[0])));
  assert.ok(work.indexOf(key(live[0])) < work.indexOf(key(d)));
  assert.ok(demand.urgent.has(key(d)), 'offscreen mirror inputs remain urgent for uploads');
});

test('a smaller mirror group fits before a group that would be split at capacity', () => {
  const plates = [1000, 1001].map(x => ({ at: { depth: lv.fine, x, y: 1000 } }));
  const large = Array.from({ length: 55 }, (_, x) => ({ depth: 99, x, y: 0 }));
  const small = { depth: 99, x: 100, y: 0 };
  const demand = P.groundWanted(g, sc, plates, w => w === plates[0] ? large : [small], () => 1, () => true);
  const [nx, ny] = P.across(g.meta, g.map, d0), admitted = demand.keys.slice(0, 56 - nx * ny).map(key);
  assert.ok(admitted.includes(key(small)));
  assert.ok(large.some(t => !admitted.includes(key(t))));
  assert.deepEqual(demand.urgent, new Set([...large, small].map(key)));
});

test('bundle rank keeps a visible source chain together and dispatches it before other admitted work', t => {
  const cells = P.cellsInView(g, sc, lv.fine);
  const plates = [
    { at: cells[0], bundle: 2 }, { at: cells[1], bundle: 1 },
    { at: cells[2], bundle: 2 }, { at: cells[3], bundle: 1 },
    { at: cells[4] },
  ];
  const tiles = Array.from({ length: 5 }, (_, x) => ({ depth: 99, x, y: 0 }));
  const make = queue => P.groundWanted(g, sc, queue, w => [tiles[plates.findIndex(p => p.at === w.at)]]);
  const ranked = make(plates), plain = make(plates.map(({ at }) => ({ at })));
  const work = demand => demand.dispatch(demand.keys, () => false).map(key);
  const order = work(ranked), baseline = work(plain), priority = [tiles[1], tiles[3]].map(key);
  const finish = list => Math.max(...priority.map(k => list.indexOf(k))) + 1;
  assert.ok(priority.every(k => order.includes(k)));
  assert.ok(finish(order) < finish(baseline));
  assert.ok(order.indexOf(key(tiles[3])) < order.indexOf(key(tiles[0])));
  assert.deepEqual(new Set(order), new Set(ranked.keys.map(key)), 'other admitted work remains dispatchable');
  const [nx, ny] = P.across(g.meta, g.map, d0), capacity = 56 - nx * ny;
  const admitted = new Set(ranked.keys.slice(0, capacity).map(key));
  assert.ok(priority.every(k => admitted.has(k)), 'the chain fits together in the pin budget');
  const competing = Array.from({ length: capacity }, (_, x) => ({ depth: 98, x, y: 0 }));
  const crowded = P.groundWanted(g, sc, [plates[0], plates[1], plates[3]], w => w === plates[0] ? competing : [tiles[plates.indexOf(w)]]);
  const pin = new Set(crowded.keys.slice(0, capacity).map(key));
  assert.ok(priority.every(k => pin.has(k)), 'the ranked chain fits ahead of an oversized competing group');
  assert.ok(competing.some(tile => !pin.has(key(tile))), 'the competing group is deferred');
  const split = ranked.dispatch([tiles[0], tiles[1]], () => false).map(key);
  assert.equal(split[0], key(tiles[0]), 'an incomplete chain does not gain dispatch priority');
  t.diagnostic(`priority chain completes after ${finish(order)} jobs, compared with ${finish(baseline)} without bundle ranks`);
});

test('speculative admission never blocks visible or mirror ground', () => {
  const visible = P.cellsInView(g, sc, lv.fine)[0];
  const remote = { depth: lv.fine, x: 1000, y: 1000 };
  const mirror = { depth: lv.fine, x: 1001, y: 1000 };
  const tiles = [0, 1, 2].map(x => ({ depth: 99, x, y: 0 }));
  const plates = [visible, remote, mirror].map(at => ({ at }));
  const demand = P.groundWanted(g, sc, plates, w => [tiles[plates.indexOf(w)]], () => 1, p => p === mirror, extra => extra, () => false);
  const keys = new Set(demand.keys.map(key));
  assert.ok(keys.has(key(tiles[0])) && keys.has(key(tiles[2])));
  assert.ok(!keys.has(key(tiles[1])));
});


test('predicted finer plates need budget even where they overlap the view', () => {
  const at = P.cellsInView(g, sc, lv.fine + 1)[0];
  assert.ok(at);
  assert.equal(P.plateInView(g, sc, at), true);
  assert.equal(P.immediatePlate(g, sc, at, false), false);
  assert.equal(P.immediatePlate(g, sc, at, true), true);
  const current = P.cellsInView(g, sc, lv.fine)[0];
  assert.equal(P.immediatePlate(g, sc, current, false), true);
});

test('extra ground follows an off-centre pinch to the predicted depth', () => {
  const goal = screenOf(10.8, 11.7, S * 8);
  const pinch = { ...sc, then: goal.cam };
  const predicted = P.levelsAt(g, goal.cam.s * sc.dpr).fine;
  const expected = P.cellsInView(g, goal, predicted).flatMap(at => P.groundUnder(g, at, 0));
  let asked = [];
  P.groundWanted(g, pinch, [], () => [], () => 1, () => false, extra => (asked = extra));
  assert.ok(asked.length > 0);
  assert.deepEqual(new Set(asked.map(key)), new Set(expected.map(key)));
});
