// The public plant look remains continuous where a kind's crown form changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const code = ['layout', 'earth', 'form', 'style'].map(plain).join('\n');
const { DESIGN, kindLook, formOf, CONE, needleSite } = new Function(`${code}\nreturn { DESIGN, kindLook, formOf, CONE, needleSite };`)();

test('a hardy tree changes colour smoothly as its cone form loses certainty', () => {
  const kind = { leaf: -0.1, frost: 243, moist: -0.2, seed: 0.05, wood: 0.7, walls: 0.7,
    pigment: 0, act: 1, frozen: 0, fell: 0, inLeaf: 1, design: DESIGN.tree, t: 280, melt: 273.15, autumn: 0, needleSite: 1 };
  const physical = [0.1, 0.2, 0.08];
  let previous, cone = false, other = false, fading = false;
  for (let i = 0; i <= 3000; i++) {
    kind.leaf = -0.1 + i * 0.0001;
    const form = formOf(kind), colour = kindLook(kind, physical).from;
    cone ||= form.form === CONE;
    other ||= form.form !== CONE;
    fading ||= form.form === CONE && form.sure > 0 && form.sure < 0.1;
    if (previous) assert.ok(Math.max(...colour.map((v, j) => Math.abs(v - previous[j]))) < 0.001);
    previous = colour;
  }
  assert.ok(cone && other && fading);
});

test('needle colours strengthen smoothly in cold and high regions', () => {
  const kind = { leaf: -0.1, frost: 243, moist: -0.2, seed: 0.05, wood: 0.7, walls: 0.7,
    pigment: 0, act: 1, frozen: 0, fell: 0, inLeaf: 1, design: DESIGN.tree, t: 280, melt: 273.15, autumn: 0 };
  const physical = [0.1, 0.2, 0.08];
  const look = (lat, height) => kindLook({ ...kind, needleSite: needleSite(lat, height) }, physical).from;
  assert.deepEqual(look(35, 500), look(50, 900));
  assert.notDeepEqual(look(35, 500), look(65, 500));
  assert.deepEqual(look(65, 500), look(-65, 500));
  assert.deepEqual(look(65, 500), look(35, 1800));
  for (const [lat, height] of [[50, 500], [65, 500], [35, 900], [35, 1800]]) {
    const a = look(lat, height), b = look(lat + 0.001, height + 0.01);
    assert.ok(Math.max(...a.map((v, i) => Math.abs(v - b[i]))) < 0.0001);
  }
});
