import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P, screenOf, worldOf } from './plate-kit.mjs';

test('moving nested windows retain overlap and enumerate the same world plates as the screens', () => {
  const g = worldOf(32), clip = new P.PlateClipmap(), depth = P.levelsAt(g, 800).fine;
  const key = p => P.keyOf(p.depth, p.x, p.y);
  let previous = new Map();
  for (const [x, y] of [[10, 10], [10.2, 10], [11, 11], [3, 4], [10, 10]]) {
    const at = screenOf(x, y, 400), regions = [{ depth, at }, { depth: depth - 1, at }];
    const cells = clip.update(g, regions), expected = regions.flatMap(r => P.cellsInView(g, r.at, r.depth));
    assert.deepEqual(new Set(cells.map(key)), new Set(expected.map(key)));
    for (const p of cells) if (previous.has(key(p))) assert.equal(p, previous.get(key(p)));
    previous = new Map(cells.map(p => [key(p), p]));
  }
});

test('wrapped copies and overlapping windows share world keys as windows change', () => {
  const g = worldOf(32), clip = new P.PlateClipmap(), depth = P.levelsAt(g, 800).fine;
  const key = p => P.keyOf(p.depth, p.x, p.y);
  for (const x of [31.8, 32.1, 32.5, 31.7]) {
    const base = screenOf(x, 10, 400), at = { ...base, wrap: true, copies: P.copiesOf(g, base.cam, base.w, true) };
    const other = P.screenAt(g, at, { ...at.cam, ox: at.cam.ox + 80 }, at.w, at.h);
    const regions = [{ depth, at }, { depth, at: other }, { depth: depth - 1, at }];
    const got = clip.update(g, regions).map(key), expected = regions.flatMap(r => P.cellsInView(g, r.at, r.depth)).map(key);
    assert.equal(got.length, new Set(got).size);
    assert.deepEqual(new Set(got), new Set(expected));
  }
});
