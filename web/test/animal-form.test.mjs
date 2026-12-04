// The mapping from a kind of taker's genes to the library's animal (web/src/animal-form.ts). Run after `npx tsc -p .`
// (`npm run build` deletes the compiled modules): `node --test test/animal-form.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The modules as the page holds them: one scope, imports and exports taken out (build.mjs `plain`).
const plain = n => readFileSync(new URL(`../dist/.js/${n}.js`, import.meta.url), 'utf8').replace(/^import .*$/gm, '').replace(/^export \{\};$/gm, '').replace(/^export /gm, '');
// Baked animals: the library's lengths, as a bake would write them.
const LENGTHS = { tortoise: 0.5, squirrel: 0.4, rabbit: 0.45, wolf: 1.4, hyena: 1.3, gazelle: 1.1, roe_deer: 1.2, fallow_deer: 1.5, white_tail: 1.7, red_deer: 2.1, sheep: 1.2, ibex: 1.3, boar: 1.5, cow: 2.3, bison: 3.0, wildebeest: 2.1, horse: 2.4, grizzly: 2.0, tiger: 2.5, goat: 1.1, pig: 1.4, donkey: 1.5, chicken: 0.4, ostrich: 1.6, giraffe: 3.2, elephant: 4.5 };
const BAKED = Object.entries(LENGTHS);
const code = ['data', 'fields', 'earth', 'animal-form'].map(plain).join('\n');
const ANIMALS = { entries: BAKED.map(([name, length_m]) => ({ name, length_m, walk: 4, graze: true })) };
const { pickOf } = new Function('ANIMALS', `${code}\nreturn { pickOf, lengthOf };`)(ANIMALS);
const name = k => BAKED[k][0];
// The genes of the starting kinds (worldgen/src/life/takers.rs): mass kg, reach, keep, coat, enzyme.
const kind = (kg, reach, keep, coat, enzyme) => ({ kg, reach, keep, coat, enzyme });

test('a kind is drawn as the animal of its mass', () => {
  assert.ok(['roe_deer', 'gazelle'].includes(name(pickOf(kind(24, -0.2, 311, 0.5, -7.0)).first)));
  assert.equal(name(pickOf(kind(300, -0.5, 311, 0.5, -6.0)).first), 'horse');
  assert.equal(name(pickOf(kind(3500, 0.3, 311, 0.0, -7.5)).first), 'elephant');
});

test('no kind is drawn as an animal whose body is absurd for its mass', () => {
  // A kind of 30 g is a small animal, never a tortoise or a deer; one of 3 kg is a small animal, not a horse.
  assert.ok(['squirrel', 'rabbit'].includes(name(pickOf(kind(0.03, -1.0, 311, 0.4, -6.0)).first)));
  assert.ok(['squirrel', 'rabbit', 'wolf'].includes(name(pickOf(kind(3, -0.5, 311, 0.5, -6.5)).first)));
  assert.equal(name(pickOf(kind(700, -0.5, 311, 0.5, -6.0)).first) in { cow: 1, bison: 1, horse: 1, grizzly: 1, giraffe: 1 }, true);
  // Whatever its mass, a drawn animal is within a factor of two of its own mass's body length.
  for (let kg = 0.03; kg < 5000; kg *= 1.3) {
    const p = pickOf(kind(kg, -0.5, 311, 0.5, -6.5));
    assert.ok(p.shapes.every(s => s > 0.4 && s < 2.5), `${kg} kg: ${name(p.first)} shapes ${p.shapes}`);
  }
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
