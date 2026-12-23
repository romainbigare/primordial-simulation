// The part of a plate that is drawn again (web/src/plate-part.ts). Run after `npx tsc -p .`: `node --test test/plate-part.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P, worldOf } from './plate-kit.mjs';

const g = worldOf(32), at = { depth: g.meta.depths[0] + 4, x: 3, y: 2 };
const [x0, y0, x1] = P.plateRect(g, at), texel = (x1 - x0) / P.PLATE_SIDE, WHOLE = [0, 0, P.PLATE_SIDE, P.PLATE_SIDE];
/** The box from texel (a, b) to texel (c, d) of the plate, half a texel inside those. */
const texels = (a, b, c, d) => [x0 + (a + 0.5) * texel, y0 + (b + 0.5) * texel, x0 + (c - 0.5) * texel, y0 + (d - 0.5) * texel];
const basis = (over = {}) => ({ at, version: 3, due: texels(100, 50, 120, 60), drawn: { dpr: 2, trees: true, water: false }, ...over });
const all = { trees: true, water: true };
const season = { id: 3, base: 3, boxes: null }, places = boxes => ({ id: 5, base: 3, boxes });
const part = (b, v = season, sides = all, dpr = 2) => P.platePart(g, at, b, sides, v, dpr);
const M = P.PART_MARGIN;

test('a plate kept of the same whole version is copied, and what is due in it is drawn, grown by the margin', () => {
  assert.deepEqual(part(basis()), { copy: true, part: [100 - M, 50 - M, 20 + 2 * M, 10 + 2 * M] });
});

test('the boxes of a version of places that the plate is behind join what is due, cut to the plate', () => {
  assert.deepEqual(part(basis(), places([texels(130, 50, 140, 60), [x0 - 9, y0 - 9, x0 - 8, y0 - 8]])), { copy: true, part: [100 - M, 50 - M, 40 + 2 * M, 10 + 2 * M] });
  assert.deepEqual(part(basis({ due: null }), places([texels(0, 0, 8, 8)])).part, [0, 0, 8 + M, 8 + M], 'kept inside the layer');
  assert.deepEqual(part(basis({ due: null, version: 5 }), places([texels(0, 0, 8, 8)])).part, [0, 0, 0, 0], 'a plate of the version holds its boxes');
});

test('the whole plate is drawn with no copy where there is nothing to start from', () => {
  const whole = { copy: false, part: WHOLE };
  assert.deepEqual(P.platePart(g, at, null, all, season, 2), whole, 'none kept');
  assert.deepEqual(part(basis({ version: 2 })), whole, 'an older season or look');
  assert.deepEqual(part(basis(), season, all, 1), whole, 'another screen');
  assert.deepEqual(part(basis(), season, { trees: false, water: false }), whole, 'its trees were taken away');
  assert.deepEqual(part(basis({ drawn: { dpr: 2, trees: false, water: true } }), season, { trees: false, water: false }), whole, 'its water was taken away');
  assert.deepEqual(part(basis({ due: P.plateRect(g, at) })), whole, 'due whole');
});

test('the due box of a plate holds every change that came', () => {
  assert.deepEqual(P.joinSquares(texels(1, 1, 3, 3), texels(10, 2, 12, 5)), [...texels(1, 1, 3, 3).slice(0, 2), ...texels(10, 2, 12, 5).slice(2)]);
  assert.equal(P.cutSquares([0, 0, 1, 1], [2, 2, 3, 3]), null);
});
