// The box of a change (web/src/change-reach.ts): as large as what it changes in a plate. Run after `npx tsc -p .`:
// `node --test test/change-reach.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plain } from './kit.mjs';

const C = new Function(`${['layout', 'lattices', 'change-reach'].map(plain).join('\n')}\nreturn { movedRect, squaresUnder, partsApart, SPLINE_PAST_SAMPLES, PLACE_WARP_SUM_M, GROUP_READ_M, PLANT_M, ASH_WARP_SHARE };`)();
const shader = name => readFileSync(new URL(`../shaders/lib/${name}.wgsl`, import.meta.url), 'utf8');
const numbers = (file, name) => new RegExp(`const ${name} = (?:vec\\df\\()?([0-9., ]+)`).exec(shader(file))[1].split(',').map(Number);

test('the reaches are the shaders\' own', () => {
  assert.equal(C.PLACE_WARP_SUM_M, numbers('rock', 'PLACE_WARP_M = vec3f\\([0-9., ]+\\); const PLACE_WARP').reduce((a, b) => a + b));
  assert.equal(C.GROUP_READ_M, numbers('landscape_anchor', 'LANDSCAPE_RADIUS_M')[1] + 2 * numbers('landscape_groups', 'COVE_SEARCH_STEP_M')[0]);
  assert.ok(C.GROUP_READ_M >= numbers('landscape_groups', 'FAN_REACH_M')[0]);
  assert.equal(C.ASH_WARP_SHARE, numbers('burn', 'ASH_WARP')[0]);
  // (The moved ground is read by the B-spline of `b_spline`, four taps a side.)
  assert.match(shader('land_cells'), /let c = b_spline\(at \/ side - 0\.5\)/);
});

test('a crater\'s box holds every point whose picture reads a moved sample, and no more than a reach beyond', () => {
  const side = 125, moved = [40, 50, 43, 53];
  const rect = C.movedRect(moved, side, side);
  // Every point a plate draws reads the samples within the spline of the points it reads: itself, and as far as the
  // warp of the loose ground's place and the groups' probes. A sample's centre weighs under two sample sides from it.
  const far = C.PLACE_WARP_SUM_M + C.GROUP_READ_M, reads = (p, k) => Math.abs(p - (k + 0.5) * side) < 2 * side + far;
  for (let p = 0; p < 100 * side; p += 7) {
    if (Array.from({ length: moved[2] - moved[0] }, (_, i) => moved[0] + i).some(k => reads(p, k))) assert.ok(p >= rect[0] && p <= rect[2], `${p}`);
  }
  assert.ok(rect[2] - rect[0] <= 3 * side + 2 * (C.SPLINE_PAST_SAMPLES * side + far), 'no rounding to squares');
  assert.deepEqual(C.squaresUnder(rect, 2000, 32, 32), rect.map(v => v / 2000));
});

test('craters apart are boxes apart', () => {
  const across = 100, at = (x, y) => y * across + x;
  assert.deepEqual(C.partsApart(new Set([at(3, 3), at(4, 4), at(5, 3), at(60, 70), at(61, 70), at(99, 0), at(0, 1)]), across),
    [[3, 3, 6, 5], [60, 70, 62, 71], [99, 0, 100, 1], [0, 1, 1, 2]]);
});
