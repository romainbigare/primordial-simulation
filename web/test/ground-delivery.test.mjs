import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const modules = () => new Function(`${['ground-types', 'cost', 'ground-delivery'].map(plain).join('\n')}\nreturn { GroundDelivery, keyOf, total };`)();
const tiles = Array.from({ length: 12 }, (_, x) => ({ depth: 5, x, y: 3 }));

test('a late screen never acknowledges a replacement tile, and repeated screens count only once', () => {
  const { GroundDelivery, keyOf, total } = modules(), d = new GroundDelivery(), key = keyOf(5, 0, 3);
  const ask = () => d.want([tiles[0]], () => false, () => false);
  const first = {}, next = {};
  ask(); d.builtPlate(first, [tiles[0]]);
  d.evicted(key);
  ask(); d.uploaded(key); d.builtPlate(next, [tiles[0]]);
  d.displayed(first);
  assert.equal(d.reporting, true);
  d.displayed(next); d.displayed(next);
  assert.equal(d.reporting, false);
  assert.equal(total('ground first visible'), 1);
  assert.equal(total('ground unused eviction'), 1);
  assert.equal(total('ground upload'), 1);
});

test('unused speculative tiles shrink prediction and useful ones restore it', () => {
  const { GroundDelivery, keyOf, total } = modules(), d = new GroundDelivery();
  d.want(d.predict(tiles), () => false, () => false);
  for (const p of tiles.slice(0, 4)) d.evicted(keyOf(p.depth, p.x, p.y));
  const reduced = d.predict(tiles);
  assert.ok(reduced.length >= 1 && reduced.length < 4);
  d.want(reduced, () => false, () => false);
  const slot = {};
  d.builtPlate(slot, reduced);
  d.displayed(slot);
  assert.ok(d.predict(tiles).length >= reduced.length);
  assert.ok(d.predict(tiles).length <= 4);
  assert.equal(total('ground prediction used'), reduced.length);
  d.clear();
  assert.equal(d.reporting, false);
});

test('worker dispatch serves persistent blockers during live traffic without passing roots', t => {
  const groundSource = plain('ground').replace(/^\{ NAV_DEPTH_STEPS, NAV_TILES \} from .*;$/m, '');
  const { GroundDispatch, GroundTiles, keyOf } = new Function(`${['ground-types', 'cost', 'ground-delivery'].map(plain).join('\n')}\n${groundSource}\nreturn { GroundDispatch, GroundTiles, keyOf };`)();
  const key = p => keyOf(p.depth, p.x, p.y);
  const blockers = tiles.slice(0, 3), urgent = new Set(blockers.map(key)), sent = [];
  const root = { depth: 0, x: 0, y: 0 }, fair = new GroundDispatch();
  const worker = { ready: true, busy: false, worker: { postMessage: p => sent.push(p) } };
  const ground = Object.create(GroundTiles.prototype);
  Object.assign(ground, {
    workers: [worker], fairDispatch: fair, urgent, kept: new Map(), stale: new Set(), making: new Set(),
    free: Array.from({ length: 56 }, (_, i) => i), meta: { depths: [0] }, builds: { gen: 1 },
    delivery: { since: () => undefined }, nav: { next: () => null }, oldest: () => null,
  });
  for (let step = 0; step < 24; step++) {
    const live = { depth: 6, x: step, y: 0 };
    const queue = [live, ...blockers.filter(p => urgent.has(key(p)))];
    if (step === 5) queue.push(root);
    ground.demanded = queue;
    ground.dispatch = admitted => admitted;
    ground.queueChanged = true;
    fair.want(queue, urgent, () => false);
    ground.next();
    const job = sent.at(-1);
    assert.ok(job, 'a worker receives a job');
    urgent.delete(key(job));
    ground.making.delete(key(job));
    worker.busy = false;
  }
  assert.deepEqual(sent.filter(p => blockers.some(b => key(b) === key(p))).map(key), blockers.map(key));
  assert.equal(key(sent[5]), key(root), 'a root goes before reserved work');
  assert.equal(sent.filter(p => p.depth === 6).length, 20, 'live traffic continues');
  t.diagnostic('three blockers served by dispatch 24; 20 live tiles and one root also dispatched');
});

test('urgent age starts on admission and is discarded when urgency or eligibility ends', () => {
  const { GroundDispatch, keyOf } = new Function(`${['ground-types', 'cost', 'ground-delivery'].map(plain).join('\n')}\nreturn { GroundDispatch, keyOf };`)();
  const fair = new GroundDispatch(), [a, b, live] = tiles, key = p => keyOf(p.depth, p.x, p.y);
  const urgent = new Set([key(a), key(b)]), queue = [live, a, b];
  fair.want([a], new Set(), () => false);
  fair.want([b], urgent, () => false);
  fair.want(queue, urgent, () => false);
  for (let i = 0; i < 5; i++) fair.dispatched(live);
  assert.equal(fair.choose(queue, () => true, 0), 2, 'ordinary demand does not give a priority age');
  assert.equal(fair.choose(queue, p => p !== b, 0), 1, 'only eligible work is chosen');
  fair.want([a], urgent, () => false);
  fair.want(queue, urgent, () => false);
  assert.equal(fair.choose(queue, () => true, 0), 1, 'a dropped candidate loses its old place');
  fair.want(queue, new Set(), () => { throw new Error('no scan without urgent work'); });
  assert.equal(fair.choose(queue, () => true, 0), 0);
});
