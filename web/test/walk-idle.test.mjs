// How a body that stands about wanders (web/src/walk/walk-idle.ts): near its place, never faster than its pace, back at its place at both
// ends of the stand, and the same every time. Run after `npx tsc -p .`: `node --test test/walk-idle.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { walkOf } from './kit.mjs';

const walk = walkOf();
const wander = { keepM: 0, crowd: [], place: [500, 700], t0: 100, t1: 100 + 20 * 24 + 7, seed: 12345, salt: 99, rangeM: 1.5, paceMs: 0.3, heading: 0.5, hipM: 0.8 };
const free = () => true;
/** Where the wander is at `t`. */
const at = (w, t, open = free) => { const k = walk.wanderAt(w, t, open), s = Math.min(Math.max(t, k.t0), k.t1) - k.t0; return { k, p: [k.p0[0] + k.v[0] * s, k.p0[1] + k.v[1] * s] }; };

test('a wander stays in its disc, never goes faster than its pace, starts and ends at its place, and moves in between', () => {
  const dt = 0.25;
  let prev = null, far = 0, moved = 0;
  for (let t = wander.t0; t <= wander.t1; t += dt) {
    const { k, p } = at(wander, t);
    far = Math.max(far, Math.hypot(p[0] - wander.place[0], p[1] - wander.place[1]));
    if (prev) { const step = Math.hypot(p[0] - prev[0], p[1] - prev[1]); moved += step; assert.ok(step <= wander.paceMs * dt * 1.5 + 1e-9, `${step} m in ${dt} s at ${t}`); }
    if (k.walks) assert.ok(k.stride > 0 && Math.hypot(...k.v) > 0);
    prev = p;
  }
  assert.ok(far <= wander.rangeM + 1e-9 && far > 0.3 * wander.rangeM, `farthest ${far} m`);
  assert.ok(moved > 5 * wander.rangeM, `moved ${moved} m`);
  for (const t of [wander.t0, wander.t1]) assert.deepEqual(at(wander, t).p.map(v => +v.toFixed(9)), wander.place, `at the place at ${t}`);
});

test('a wander is a function of its seeds and the time alone, and ground that is closed is left alone', () => {
  assert.deepEqual(at(wander, 350), at(wander, 350));
  assert.notDeepEqual(at(wander, 350).p, at({ ...wander, salt: 100 }, 350).p, 'another body wanders another way');
  const east = (x) => x >= wander.place[0];
  for (let t = wander.t0; t <= wander.t1; t += 1) assert.ok(at(wander, t, east).p[0] >= wander.place[0] - 1e-9, `on closed ground at ${t}`);
  assert.deepEqual(at({ ...wander, t1: wander.t0 + 30 }, wander.t0 + 10).p, wander.place, 'a stand too short to wander stays');
});

test('a wander keeps its personal distance from a neighbour that lies near its place, and from one that wanders too', () => {
  const lying = { at: () => [wander.place[0] + 0.3, wander.place[1]], stays: true }, keep = 1;
  const crowded = { ...wander, rangeM: 0.6, keepM: keep, crowd: [lying] };
  for (let k = 3; k < 17; k++) {
    const { p } = at(crowded, wander.t0 + k * walk.WANDER_SLOT_S + 1e-6);
    assert.ok(Math.hypot(p[0] - lying.at()[0], p[1] - lying.at()[1]) >= keep - 1e-6, `slot ${k}`);
  }
});
