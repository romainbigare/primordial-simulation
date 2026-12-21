import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P, screenOf, worldOf } from './plate-kit.mjs';

test('the pinch window can supply its fine source before unrelated detail, with base coverage preserved', () => {
  const g = worldOf(32, 2), sc = screenOf(7.1, 28.3, 9000, 390, 675);
  const depth = P.levelsAt(g, sc.cam.s * sc.dpr).fine, focal = { x: 72, y: 524 };
  const cell = P.cellsInView(g, sc, depth).find(at => {
    const [l, t, r, b] = P.cellRect(g, sc, { at, copy: 0 });
    return l <= focal.x && focal.x < r && t <= focal.y && focal.y < b;
  });
  const key = p => P.keyOf(p.depth, p.x, p.y);
  const queue = P.wants(g, sc, () => false, () => true, [], 248);
  const before = queue.map(w => key(w.at));
  P.orderSources(g, sc, queue, focal, () => false, new Map(), 5, () => 0);
  assert.deepEqual(new Set(queue.map(w => key(w.at))), new Set(before));
  assert.ok(P.isBase(g, queue[0].at));
  const first = queue.filter(w => w.bundle === 1).map(w => key(w.at));
  assert.deepEqual(first, P.windowOf(g, cell, depth).map(key));
  assert.equal(P.sourceOf(g, cell, p => first.includes(key(p)) ? 1 : null).soft, 0);
});
