import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { PlateDrawing, dataReady, drawCover } = new Function('detailReady',
  `${plain('plate-draw')}\nreturn { PlateDrawing, dataReady, drawCover };`)(() => true);

test('slices reuse the admitted footprint and check each current tile and the slot generation', () => {
  const at = { depth: 5, x: 0, y: 0 }, d = new PlateDrawing(3, at, 7);
  const tree = { depth: 8, x: 1, y: 1 }, ground = [at, tree], held = new Set(ground);
  const slot = { at, version: 7, ground };
  const st = { store: { slot: n => n === 3 ? slot : null }, land: { tiles: held } };
  assert.equal(dataReady(st, d, null), true);
  held.delete(tree);
  assert.equal(dataReady(st, d, null), false);
  held.add(tree);
  slot.version++;
  assert.equal(dataReady(st, d, null), false);
  slot.version--;
  slot.stale = true;
  assert.equal(dataReady(st, d, null), false);
  assert.equal(dataReady({ land: null }, d, {}), true);
});

test('a treeless plate still clears the slice of its reused canopy layer', () => {
  const d = new PlateDrawing(3, {}, 7), clip = [0, 14, 258, 39], calls = [];
  const gpu = { pass: (...args) => { calls.push(args); return { end: () => calls.push('end') }; } };
  drawCover({ arrays: { canopy: 'leaf' }, layer: null }, gpu, d, clip);
  assert.deepEqual(calls, [[{ of: 'leaf', layer: 3 }, [0, 0, 0, 0], clip], 'end']);
});

test('replanning reuses only matching footprints and always checks residency', () => {
  const at = { depth: 6, x: 0, y: 1 };
  let reads = 0, resident = false;
  const planFor = new Function('queueFor', 'plateReads', 'placeKey', 'immediatePlate', 'groundWanted', 'isBase',
    `${plain('map-plan')}\nreturn planFor;`)(
    (_g, _sc, a) => [{ want: { at, ready: a.ready(at) }, aside: false }],
    () => { reads++; return { ground: [at] }; }, () => 1, () => true, () => ({}), () => false);
  const g = { meta: { depths: [5, 13], size: 256 }, map: { w: 32, h: 32, square_depth: 2 } };
  const shown = { id: 1, cover: 1 };
  const st = { store: { size: 0 }, versions: { shown, current: shown }, budget: { speculationWake() {} },
    land: { tiles: { want() {}, has: () => resident } } };
  const run = dpr => (st.plan = planFor(st, g, { cam: {}, then: {}, dpr })).queue[0].ready;
  assert.equal(run(2), false);
  resident = true;
  assert.equal(run(2), true);
  assert.equal(reads, 1);
  run(1);
  assert.equal(reads, 2);
  shown.id++;
  run(1);
  assert.equal(reads, 3);
});

test('monthly zoom uses only spare slots and resident shown inputs while the mirror waits', () => {
  const root = { depth: 5, x: 0, y: 0 }, at = { ...root, depth: 6 };
  const shown = { id: 1, cover: 10, look: 'a' }, pending = { id: 2, cover: 20, look: 'a', fadeMs: 100 };
  let asked, fading = false, resident = true;
  const refinementOrder = new Function('keyOf', 'plateInView', `${plain('plate-queue')}\nreturn refinementOrder;`)(d => d, () => true);
  const planFor = new Function('queueFor', 'plateReads', 'placeKey', 'immediatePlate', 'groundWanted', 'isBase', 'mirrorOf', 'refinementOrder', 'parentOf',
    `${plain('map-plan')}\nreturn planFor;`)(
    (_g, _sc, a) => [{ want: { at: root, ready: a.ready(root) }, aside: true }, { want: { at, held: true }, aside: true }],
    (_st, _g, p, cover) => ({ ground: [{ ...p, x: cover }] }), p => p.depth, () => true,
    (_g, _sc, queue) => { asked = queue.map(w => w.at); }, () => false, () => [root], refinementOrder, () => root);
  const g = { meta: { depths: [5, 13], size: 256 }, map: { w: 32, h: 32, square_depth: 2 } };
  const st = { store: { size: 3, slot: () => null, best: p => p === root ? 0 : null, counts: () => ({ held: 1 }) }, sharp: {},
    versions: { shown, pending, current: pending, fading: () => fading }, budget: { speculationWake() {} },
    land: { tiles: { want() {}, has: t => resident && t.x === shown.cover } } };
  const run = () => st.plan = planFor(st, g, { cam: {}, then: {}, dpr: 2 });
  const plan = run();
  assert.deepEqual(plan.queue.map(w => w.version), [2, 1]);
  assert.equal(plan.queue[1].refinement[0].x, shown.cover);
  assert.equal(plan.dependencies.get(root.depth)[0].x, pending.cover);
  assert.equal(plan.dependencies.has(at.depth), false);
  assert.deepEqual(asked, [root]);
  fading = true;
  assert.equal(run().queue.length, 1);
  fading = false;
  resident = false;
  assert.equal(run().queue.length, 1);
  resident = true;
  st.store.size--;
  assert.equal(run().queue.length, 1);
});
