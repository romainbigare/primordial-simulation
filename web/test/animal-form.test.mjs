// The mapping from a kind of taker's genes to the library's animal (web/src/animal-form.ts). Run after `tsc -p .`
// (`npm run build`): `node --test test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The modules as the page holds them: one scope, imports and exports taken out (build.mjs `plain`).
const plain = n => readFileSync(new URL(`../dist/.js/${n}.js`, import.meta.url), 'utf8').replace(/^import .*$/gm, '').replace(/^export \{\};$/gm, '').replace(/^export /gm, '');
// Baked animals: the library's lengths, as a bake would write them.
const BAKED = [['mouse', 0.09], ['tortoise', 0.25], ['hare', 0.6], ['roe_deer', 1.1], ['red_deer', 1.9], ['bison', 3.0]];
const code = ['data', 'fields', 'earth', 'animal-form'].map(plain).join('\n');
const ANIMALS = { entries: BAKED.map(([name, length_m]) => ({ name, length_m, walk: 4, graze: true })) };
const { pickOf } = new Function('ANIMALS', `${code}\nreturn { pickOf, lengthOf };`)(ANIMALS);
const name = k => BAKED[k][0];
// The genes of the starting kinds (worldgen/src/life/takers.rs): mass kg, reach, keep, coat, enzyme.
const kind = (kg, reach, keep, coat, enzyme) => ({ kg, reach, keep, coat, enzyme });

test('the starting kinds are drawn as the animal of their mass', () => {
  assert.equal(name(pickOf(kind(0.03, -1.52, 310, 0.2, -6.3)).first), 'mouse');
  assert.equal(name(pickOf(kind(3, -0.824, 311, 0.4, -6.8)).first), 'hare');
  assert.equal(name(pickOf(kind(400, -0.523, 311, 0.8, -7.3)).first), 'bison');
});

test('a kind that keeps no heat of its own is the animal that keeps none', () => {
  assert.equal(name(pickOf(kind(2, -1.0, 250, 0.0, -6.0)).first), 'tortoise');
});

test('a kind passes from one animal to the next animal by animal, never by a jump', () => {
  let before = null;
  for (let kg = 24; kg <= 150; kg *= 1.02) {
    const p = pickOf(kind(kg, -0.2, 311, 0.5, -7.0));
    if (before && before.first === p.first && before.second === p.second) assert.ok(Math.abs(before.share - p.share) < 0.1, `a step of the share at ${kg} kg`);
    // Where the lead changes hands the two animals share the kind equally, whatever each is.
    if (before && before.first !== p.first) assert.ok(Math.abs(before.share - 0.5) < 0.1 && Math.abs(p.share - 0.5) < 0.1, `a jump at ${kg} kg`);
    before = p;
  }
});

test('nothing baked, nothing drawn; the shapes come from the animal, the size from the mass', () => {
  const none = new Function('ANIMALS', `${code}\nreturn pickOf;`)({ entries: [] });
  assert.equal(none(kind(60, 0, 311, 0.4, -7)), null);
  const p = pickOf(kind(24, -0.2, 311, 0.5, -7.0));
  assert.ok(p.shapes.every(s => s > 0.5 && s < 2.5), `shapes ${p.shapes}`);
});
