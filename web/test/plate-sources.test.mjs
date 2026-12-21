import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P, fieldOf, screenOf, worldOf } from './plate-kit.mjs';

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

test('the focal source comes into focus through its neighbours before the view is fully built', () => {
  const g = P.gridOf({ size: 256, gutter: 2, depths: [5, 13] }, { w: 32, h: 32, cell_m: 2000, square_depth: 2 },
    320000, 2, { slots: 248, w: 780, h: 1350 });
  const s = 7763.19, x = 20.375, y = 22.863, sc = screenOf(x - 195 / s, y - 337.5 / s, s, 390, 675);
  const { fine, zoom } = P.levelsAt(g, 2 * s), focus = new P.Focus(), drawn = new Set();
  const key = at => P.keyOf(at.depth, at.x, at.y), held = p => P.isBase(g, p) || drawn.has(key(p));
  const slot = p => held(p) ? key(p) : null;
  const fineCells = P.cellsInView(g, sc, fine);
  for (let i = 0; i <= fineCells.length; i++) {
    const field = fieldOf(g, sc, slot, focus, i * P.STEP_CAP_MS);
    for (const cell of field.cells) {
      const [l, t, r, b] = P.squaresOfPlate(g, cell.at);
      if (l <= x && x < r && t <= y && y < b && P.levelAt(field, cell, (x - l) / (r - l), (y - t) / (b - t)) >= zoom) return;
    }
    const jobs = P.wants(g, sc, held, () => true, [], g.room.slots - P.baseCount(g))
      .filter(w => !w.held && P.immediatePlate(g, sc, w.at, false));
    P.orderSources(g, sc, jobs, null, held, new Map(), 5, () => 0);
    drawn.add(key(jobs[0].at));
  }
  assert.fail('the neighbouring sources held down the focal level for a full screen of draws');
});
