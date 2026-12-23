// The burns of god mode (web/src/burns.ts): where a front stands at a time, and the squares it sweeps. Run after `npx tsc -p .`: `node --test test/burns.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

let clock = 0;
const scene = { ms: () => clock };
const { Burns } = new Function('scene', `${['layout', 'ground-types', 'plate-grid', 'lattices', 'change-reach', 'burns'].map(plain).join('\n')}\nreturn { Burns };`)(scene);

const W = 20, CELL = 2000;
/** A burn that took in the middle of square 10 of a row of `W` squares and burnt half of each. */
function burning() {
  clock = 0;
  const b = new Burns();
  b.add([[10.5 * CELL, 0.5 * CELL]], [0, 0], new Map(Array.from({ length: W }, (_, i) => [i, 0.5])), { crown: 0.5, length: 2 }, 3, W, CELL);
  return b;
}
const reach = (u, k = 0) => u[k * 32 * 4 + 4];
const groundReach = (u, k = 0) => u[k * 32 * 4 + 7 * 4 + 1];

test('a front stands where the time it is read at puts it, and the plates are read at their own time', () => {
  const b = burning(), ms = b.list[0].ms;
  const u = b.uniforms(ms / 2, 3, 0);
  assert.ok(reach(u) > 0 && reach(u) < b.list[0].end, 'half way through');
  assert.equal(groundReach(u), 0, 'the plates shown were drawn before it began');
  const same = b.uniforms(ms / 2, 3, ms / 2);
  assert.equal(groundReach(same), reach(same), 'a plate reads its own time for both');
  assert.deepEqual(b.uniforms(ms / 2, 3, ms / 2), b.uniforms(ms / 2, 3, ms / 2), 'a function of the time alone');
  assert.ok(reach(b.uniforms(10 * ms, 3, 0)) >= 1e9, 'a front that has played out has passed every square');
});

test('a front that goes on changes the ground it has crossed, as large as it came; a burn that played out all it lies on', () => {
  const b = burning(), ms = b.list[0].ms;
  const hull = list => list.reduce((a, r) => [Math.min(a[0], r[0]), Math.min(a[1], r[1]), Math.max(a[2], r[2]), Math.max(a[3], r[3])]);
  const first = hull(b.step(ms / 4, 3, W, CELL).swept), later = hull(b.step(ms / 2, 3, W, CELL).swept);
  assert.ok(first[0] < 10.5 * CELL && first[2] > 10.5 * CELL, 'about where it took');
  assert.ok(first[2] - first[0] < W * CELL, 'not the whole row yet');
  assert.ok(later[2] - later[0] > first[2] - first[0], 'it widens as the front goes on');
  const end = b.step(100 * ms, 3, W, CELL);
  assert.ok(end.ended);
  const all = hull(end.swept);
  assert.ok(all[0] <= 0 && all[2] >= W * CELL, 'every square it lay on');
});
