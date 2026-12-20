// The woody canopy uses local autumn for colour and the model for leaf area.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { autumnAt, kindLook, DESIGN, drawnLeft, leavesAt, STOOD } = new Function(
  `${['data', 'earth', 'form', 'layout', 'style', 'kinds_before', 'canopy', 'season'].map(plain).join('\n')}
  return { autumnAt, kindLook, DESIGN, drawnLeft, leavesAt, STOOD };`)();

test('only local autumn colours a shedding tree, even during frost or drought', () => {
  const tree = { leaf: 0.25, wood: 0.8, walls: 0.8, moist: -0.3, frost: 250, pigment: -5.2,
    act: 0, frozen: 0, fell: 0.75, inLeaf: 0.25, seed: 0.05, design: DESIGN.tree, melt: 273, needleSite: 0 };
  for (const latitude of [-45, 45]) for (const frozen of [0, 1]) for (let month = 0; month < 12; month++) {
    const autumn = autumnAt(month, latitude);
    const l = kindLook({ ...tree, frozen, t: frozen ? 270 : 290, autumn }, [0.05, 0.12, 0.04]);
    assert.equal(l.left, tree.inLeaf);
    const local = (month + (latitude < 0 ? 6 : 0)) % 12;
    if (local < 8 || local > 10) for (const [r, g] of [l.from, l.to]) assert.ok(g > r);
    if (local === 9) assert.ok(l.to[0] > l.to[1]);
  }
  assert.equal(autumnAt(9, 0), 0);
});

test('a spring or autumn plate holds both ends of the blend and the leaves move all month', () => {
  const before = { w: 1, h: 1, cols: 1, planes: { kinds: 1, height: 0, label: 1 },
    table: [10, 0, 0, 0, 7, 0, 0, 0], stood: new Float32Array(STOOD.n) };
  before.stood[STOOD.left] = 0.5;
  assert.equal(drawnLeft(0.75, before, 0, 7), 0.75);
  assert.equal(drawnLeft(0.25, before, 0, 7), 0.5);
  assert.equal(drawnLeft(0.25, before, 0, 8), 0.25);
  assert.equal(leavesAt(0), 0);
  assert.equal(leavesAt(1), 1);
  for (let i = 1; i <= 100; i++) assert.ok(leavesAt(i / 100) > leavesAt((i - 1) / 100));
});
