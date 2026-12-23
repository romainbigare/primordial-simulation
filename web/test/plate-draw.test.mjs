import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { PlateDrawing, dataReady, drawCover } = new Function('detailReady', 'PLATE_SIDE',
  `${plain('plate-draw')}\nreturn { PlateDrawing, dataReady, drawCover };`)(() => true, 258);

test('slices reuse the admitted footprint and check each current tile and the slot generation', () => {
  const at = { depth: 5, x: 0, y: 0 }, d = new PlateDrawing(3, at, 7);
  const tree = { depth: 8, x: 1, y: 1 }, ground = [at, tree], held = new Set(ground);
  const slot = { at, version: 7, ground };
  const st = { store: { slot: n => n === 3 ? slot : null }, land: { tiles: held }, versions: { pending: null } };
  assert.equal(dataReady(st, d, null), true);
  held.delete(tree);
  assert.equal(dataReady(st, d, null), false);
  held.add(tree);
  slot.version++;
  assert.equal(dataReady(st, d, null), false);
  slot.version--;
  slot.due = [0, 0, 1, 1];
  assert.equal(dataReady(st, d, null), true, 'a change while it is drawn leaves it to be drawn again, not dropped');
  assert.equal(dataReady({ land: null }, d, {}), true);
});

test('a slice with no plant still clears its part of the reused canopy and tree layers', () => {
  const d = new PlateDrawing(3, {}, 7), clip = [10, 14, 40, 39], calls = [];
  d.trees = 2;
  const st = { arrays: { canopy: 'leaf', trees: 'depth' }, layer: null, live: { coverInto: (_gpu, to, draw, c) => { calls.push([to, c]); draw(null); } } };
  drawCover(st, {}, d, clip);
  assert.deepEqual(calls, [[{ picture: { of: 'leaf', layer: 3 }, trees: { of: 'depth', layer: 2 } }, clip]]);
});

test('replanning reuses only matching footprints and always checks residency', () => {
  const at = { depth: 6, x: 0, y: 1 };
  let reads = 0, resident = false;
  const planFor = new Function('queueFor', 'plateReads', 'placeKey', 'immediatePlate', 'groundWanted', 'isBase', 'groundFor',
    `${plain('map-plan')}\nreturn planFor;`)(
    (_g, _sc, a) => [{ want: { at, ready: a.ready(at) }, aside: false }],
    () => { reads++; return { ground: [at] }; }, () => 1, () => true, () => ({}), () => false, st => t => st.land.tiles.has(t));
  const g = { meta: { depths: [5, 13], size: 256 }, map: { w: 32, h: 32, square_depth: 2 } };
  const shown = { id: 1, cover: 1 };
  const st = { store: { size: 0 }, versions: { shown, current: shown }, budget: { },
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
