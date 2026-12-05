// The mapping from a kind of taker's genes to the library's animal (web/src/animal-form.ts). Run after `npx tsc -p .`
// (`npm run build` deletes the compiled modules): `node --test test/animal-form.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain, BAKED, ANIMALS } from './kit.mjs';

const code = ['data', 'fields', 'earth', 'animal-form'].map(plain).join('\n');
const { pickOf } = new Function('ANIMALS', `${code}\nreturn { pickOf, lengthOf };`)(ANIMALS);
const name = k => BAKED[k][0];
// The genes of the starting kinds (worldgen/src/life/takers.rs): mass kg, reach, keep, coat, enzyme, strength.
const kind = (kg, reach, keep, coat, enzyme, strength = -0.5) => ({ kg, reach, keep, coat, enzyme, strength });

test('a kind is drawn as the animal of its mass', () => {
  assert.ok(['roe_deer', 'gazelle'].includes(name(pickOf(kind(24, -0.2, 311, 0.5, -7.0)).first)));
  assert.equal(name(pickOf(kind(300, -0.5, 311, 0.5, -6.0)).first), 'horse');
  assert.equal(name(pickOf(kind(3500, 0.3, 311, 0.0, -7.5)).first), 'elephant');
});

test('no kind is drawn as an animal whose body is absurd for its mass', () => {
  // A kind of 30 g is a small animal, never a tortoise or a deer; one of 3 kg is a small animal, not a horse.
  assert.ok(['squirrel', 'rabbit'].includes(name(pickOf(kind(0.03, -1.0, 311, 0.4, -6.0)).first)));
  assert.ok(['squirrel', 'rabbit', 'chicken'].includes(name(pickOf(kind(3, -0.5, 311, 0.5, -6.5)).first)));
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

/** The starting kinds of plant-eaters (worldgen/src/life/takers.rs, strength -0.5) and of hunters (strengths 1 and 1.5). */
const PLANT_EATERS = [kind(0.0316, -1.52, 310, 0.2, -6.3), kind(3, -0.824, 311, 0.4, -7.0), kind(60, 0, 311, 0.4, -7.2), kind(400, -0.523, 311, 0.8, -7.5), kind(2, -1.0, 250, 0, -6.7)];
const SMALL_HUNTER = kind(5, -0.5, 311, 0.4, -9, 1), LARGE_HUNTER = kind(60, -0.5, 311, 0.4, -9, 1.5);
const HUNTERS = ['wolf', 'hyena', 'tiger', 'red_fox'];

test('the starting hunters are drawn as hunters of their mass', () => {
  assert.equal(name(pickOf(SMALL_HUNTER).first), 'red_fox');
  assert.ok(['wolf', 'hyena'].includes(name(pickOf(LARGE_HUNTER).first)));
  for (const k of [SMALL_HUNTER, LARGE_HUNTER]) assert.ok([pickOf(k).first, pickOf(k).second].every(a => HUNTERS.includes(name(a))));
});

test('a kind that takes no prey is never drawn as a hunter, and one that takes prey never as another animal', () => {
  for (let kg = 0.03; kg < 5000; kg *= 1.1) {
    const plant = pickOf(kind(kg, -0.5, 311, 0.5, -7.0)), prey = pickOf(kind(kg, -0.5, 311, 0.5, -9.0, 0.5));
    assert.ok([plant.first, plant.second].every(a => !HUNTERS.includes(name(a))), `${kg} kg of no strength: ${name(plant.first)}, ${name(plant.second)}`);
    assert.ok([prey.first, prey.second].every(a => HUNTERS.includes(name(a))), `${kg} kg of strength: ${name(prey.first)}, ${name(prey.second)}`);
  }
  for (const k of [kind(5, -0.5, 311, 0.4, -7.0), kind(60, -0.5, 311, 0.4, -7.0)]) assert.ok(!HUNTERS.includes(name(pickOf(k).first)));
  assert.ok(!HUNTERS.includes(name(pickOf(kind(5, -0.5, 311, 0.4, -9.0, 0)).first)), 'a strength of 0 takes no prey');
});

test('the picks of the starting plant-eaters are the animals they were drawn as before hunters were told apart', () => {
  assert.deepEqual(PLANT_EATERS.map(k => name(pickOf(k).first)), ['ostrich', 'chicken', 'fallow_deer', 'grizzly', 'tortoise']);
});

test('where no hunter is baked, a hunter is drawn as the plain pick', () => {
  const nothing = new Function('ANIMALS', `${code}\nreturn pickOf;`)({ entries: ANIMALS.entries.filter(e => !HUNTERS.includes(e.name)) });
  assert.ok(nothing(SMALL_HUNTER).first >= 0);
});
