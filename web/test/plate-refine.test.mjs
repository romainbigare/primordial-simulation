import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';
import { P, screenOf, worldOf } from './plate-kit.mjs';

const refinementOrder = new Function('keyOf', 'plateInView', `${plain('plate-queue')}\nreturn refinementOrder;`)(P.keyOf, P.plateInView);
const g = worldOf(32), sc = screenOf(10, 10, 400);
const depth = P.levelsAt(g, sc.cam.s * sc.dpr).fine;
const visible = P.cellsInView(g, sc, depth);
const key = p => P.keyOf(p.depth, p.x, p.y);
const entry = (at, held, ready = true) => ({ want: { at, why: 'rank', held, ready }, aside: true });

test('mirror entries precede ready visible shown refinements and the remaining pending entries', () => {
  const [a, b, c, d, e] = visible;
  assert.ok(e, 'the view has enough visible places');
  const outside = { depth, x: 0, y: 0 };
  assert.equal(P.plateInView(g, sc, outside), false);
  const pending = [entry(a, true), entry(b, false), entry(c, true), entry(d, true), entry(e, true), entry(outside, true)];
  const before = structuredClone(pending), mirror = new Set([key(b), key(c)]);
  const result = refinementOrder(g, sc, pending, p => key(p) === key(d), p => key(p) !== key(e), mirror);
  assert.deepEqual(result, [pending[1], pending[2],
    { want: { at: a, why: 'rank', held: false, ready: true }, aside: false },
    { want: { at: c, why: 'rank', held: false, ready: true }, aside: false },
    pending[0], pending[3], pending[4], pending[5]]);
  assert.deepEqual(pending, before);
  assert.equal(result[0], pending[1]);
});

test('ready but unheld pending plates cannot admit shown work, and a place is refined once', () => {
  const [a, b] = visible, pending = [entry(a, false, true), entry(b, true), entry(b, true)];
  const result = refinementOrder(g, sc, pending, () => false, () => true, new Set());
  assert.deepEqual(result.filter(q => !q.aside).map(q => q.want.at), [b]);
  assert.deepEqual(result.filter(q => q.aside), pending);
});
