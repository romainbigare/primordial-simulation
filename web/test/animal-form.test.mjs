// The mapping from a kind of taker's genes to the library's animal (web/src/animal-form.ts). Run after `npx tsc -p .`
// (`npm run build` deletes the compiled modules): `node --test test/animal-form.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain, BAKED, ANIMALS } from './kit.mjs';

const code = ['layout', 'data', 'fields', 'earth', 'map-camera', 'live-lod', 'animal-form', 'walk/walk-kinds'].map(plain).join('\n');
const { pickOf, herdSize, drawnKind, lengthOf, seenAtClosest, MOST_PX_PER_M, SEEN_FROM_CSS_PX, LIBRARY } = new Function('ANIMALS', `${code}\nreturn { pickOf, herdSize, drawnKind, lengthOf, seenAtClosest, MOST_PX_PER_M, SEEN_FROM_CSS_PX, LIBRARY };`)(ANIMALS);
/** The animals a kind is drawn as, by the herd its genes keep (walk-kinds.ts `herdSize`). */
const pick = k => pickOf(k, herdSize({ adultKg: k.kg, ...k }));
const name = k => BAKED[k][0];
// The genes of the starting kinds (worldgen/src/life/takers.rs): mass kg, reach, keep, coat, enzyme, strength.
const kind = (kg, reach, keep, coat, enzyme, strength = -0.5) => ({ kg, reach, keep, coat, enzyme, strength });

test('a kind is drawn as the animal of its mass', () => {
  assert.ok(['roe_deer', 'gazelle'].includes(name(pick(kind(24, -0.2, 311, 0.5, -7.0)).first)));
  assert.equal(name(pick(kind(300, -0.5, 311, 0.5, -6.0)).first), 'horse');
  assert.equal(name(pick(kind(3500, 0.3, 311, 0.0, -7.5)).first), 'elephant');
});

test('no kind is drawn as an animal whose body is absurd for its mass', () => {
  // A kind of 30 g is a mouse, never an ostrich or a deer; one of 3 kg is a small animal, not a horse.
  assert.equal(name(pick(kind(0.03, -1.0, 311, 0.4, -6.0)).first), 'mouse');
  assert.ok(['squirrel', 'rabbit', 'chicken'].includes(name(pick(kind(3, -0.5, 311, 0.5, -6.5)).first)));
  assert.equal(name(pick(kind(700, -0.5, 311, 0.5, -6.0)).first) in { cow: 1, bison: 1, horse: 1, giraffe: 1 }, true);
  // Whatever its mass, a drawn animal is within a factor of two of its own mass's body length.
  for (let kg = 0.03; kg < 5000; kg *= 1.3) {
    const p = pick(kind(kg, -0.5, 311, 0.5, -6.5));
    assert.ok(p.shapes.every(s => s > 0.4 && s < 2.5), `${kg} kg: ${name(p.first)} shapes ${p.shapes}`);
  }
});

test('a kind that keeps no heat of its own is an animal that keeps none, at any mass', () => {
  assert.equal(name(pick(kind(2, -1.0, 250, 0.0, -6.0)).first), 'tortoise');
  const cold = ['tortoise', 'lizard', 'monitor'];
  for (let kg = 0.005; kg < 100; kg *= 1.2) {
    const p = pick(kind(kg, -1.0, 250, 0.0, -6.0));
    assert.ok([p.first, p.second].every(a => cold.includes(name(a))), `${kg} kg: ${name(p.first)}, ${name(p.second)}`);
  }
  assert.equal(name(pick(kind(0.02, -1.5, 250, 0.0, -6.0)).first), 'lizard');
  assert.equal(name(pick(kind(3, -0.5, 250, 0.0, -9.0, 1)).first), 'monitor');
});

test('a kind is drawn within a factor of two of its own mass wherever an animal is that near', () => {
  for (const [kg, want] of [[0.03, 'mouse'], [0.4, 'squirrel'], [600, 'cow'], [1100, 'giraffe'], [3500, 'elephant']]) {
    assert.equal(name(pick(kind(kg, kg > 1000 ? 0.4 : -0.5, 311, 0.5, -7.0)).first), want, `${kg} kg`);
  }
  assert.equal(name(pick(kind(4.8, -0.5, 311, 0.5, -9.0, 1)).first), 'red_fox');
});

test('a kind passes from one animal to the next animal by animal, never by a jump', () => {
  let before = null;
  for (let kg = 24; kg <= 150; kg *= 1.02) {
    const p = pick(kind(kg, -0.2, 311, 0.5, -7.0));
    if (before && before.first === p.first && before.second === p.second) assert.ok(Math.abs(before.share - p.share) < 0.1, `a step of the share at ${kg} kg`);
    // Where the lead changes hands the two animals share the kind equally, whatever each is.
    if (before && before.first !== p.first) assert.ok(Math.abs(before.share - 0.5) < 0.1 && Math.abs(p.share - 0.5) < 0.1, `a jump at ${kg} kg`);
    before = p;
  }
});

test('nothing baked, nothing drawn; the shapes come from the animal, the size from the mass', () => {
  const none = new Function('ANIMALS', `${code}\nreturn pickOf;`)({ animal_count: 0, entries: [] });
  assert.equal(none(kind(60, 0, 311, 0.4, -7), 1), null);
  const p = pick(kind(24, -0.2, 311, 0.5, -7.0));
  assert.ok(p.shapes.every(s => s > 0.5 && s < 2.5), `shapes ${p.shapes}`);
});

/** The starting kinds of plant-eaters (worldgen/src/life/takers.rs, strength -0.5) and of hunters (strengths 1 and 1.5). */
const PLANT_EATERS = [kind(0.0316, -1.52, 310, 0.2, -6.3), kind(3, -0.824, 311, 0.4, -7.0), kind(60, 0, 311, 0.4, -7.2), kind(400, -0.523, 311, 0.8, -7.5), kind(2, -1.0, 250, 0, -6.7)];
const SMALL_HUNTER = kind(5, -0.5, 311, 0.4, -9, 1), LARGE_HUNTER = kind(60, -0.5, 311, 0.4, -9, 1.5);
const HUNTERS = ['wolf', 'hyena', 'tiger', 'red_fox'];

test('the starting hunters are drawn as hunters of their mass', () => {
  assert.equal(name(pick(SMALL_HUNTER).first), 'red_fox');
  assert.ok(['wolf', 'hyena'].includes(name(pick(LARGE_HUNTER).first)));
  for (const k of [SMALL_HUNTER, LARGE_HUNTER]) assert.ok([pick(k).first, pick(k).second].every(a => HUNTERS.includes(name(a))));
});

test('a kind that takes no prey is never drawn as a hunter, and one that takes prey never as another animal', () => {
  for (let kg = 0.03; kg < 5000; kg *= 1.1) {
    const plant = pick(kind(kg, -0.5, 311, 0.5, -7.0)), prey = pick(kind(kg, -0.5, 311, 0.5, -9.0, 0.5));
    assert.ok([plant.first, plant.second].every(a => !HUNTERS.includes(name(a))), `${kg} kg of no strength: ${name(plant.first)}, ${name(plant.second)}`);
    // (A hunter too small to be seen is drawn as one of the icons of its size, none of which hunts.)
    if (drawnKind(kg)) assert.ok([prey.first, prey.second].every(a => HUNTERS.includes(name(a))), `${kg} kg of strength: ${name(prey.first)}, ${name(prey.second)}`);
  }
  for (const k of [kind(5, -0.5, 311, 0.4, -7.0), kind(60, -0.5, 311, 0.4, -7.0)]) assert.ok(!HUNTERS.includes(name(pick(k).first)));
  assert.ok(!HUNTERS.includes(name(pick(kind(5, -0.5, 311, 0.4, -9.0, 0)).first)), 'a strength of 0 takes no prey');
});

test('the picks of the starting plant-eaters are the animals of their masses', () => {
  assert.deepEqual(PLANT_EATERS.map(k => name(pick(k).first)), ['mouse', 'chicken', 'fallow_deer', 'horse', 'tortoise']);
});

test('where no hunter is baked, a hunter is drawn as the plain pick', () => {
  const entries = ANIMALS.entries.slice(0, ANIMALS.animal_count).filter(e => !HUNTERS.includes(e.name));
  const nothing = new Function('ANIMALS', `${code}\nreturn pickOf;`)({ animal_count: entries.length, entries });
  assert.ok(nothing(SMALL_HUNTER, 1).first >= 0);
});

test('a kind that keeps a herd is drawn as an animal that feeds in herds, never as a bear', () => {
  // The large grazer of the starting kinds (thick coat, a gut between a grazer's and a bear's) keeps a herd of over a hundred.
  const grazer = kind(285, -0.523, 311, 0.8, -7.43), herd = pick(grazer);
  assert.ok(herdSize({ adultKg: 285, ...grazer }) > 100);
  assert.ok([herd.first, herd.second].every(a => name(a) !== 'grizzly'), `${name(herd.first)}, ${name(herd.second)}`);
  assert.equal(name(pickOf(grazer, 1).first), 'grizzly');
});

test('a kind is shown on the map from the size the eye sees at the closest zoom, by its size alone', () => {
  const least = SEEN_FROM_CSS_PX / MOST_PX_PER_M, atLimit = (least / lengthOf(1)) ** 3;
  assert.ok(seenAtClosest(least) && !seenAtClosest(least * 0.999));
  assert.ok(drawnKind(atLimit * 1.001) && !drawnKind(atLimit * 0.999), `${atLimit} kg`);
  // Just above the limit a kind is a small animal with sprites, just below it an animal of its icon alone.
  for (const [kg, drawn] of [[atLimit * 1.01, true], [atLimit * 0.99, false], [0.3, true], [0.01, false]]) {
    for (const k of [kind(kg, -1.0, 311, 0.4, -6.3), kind(kg, -1.0, 250, 0.0, -6.0), kind(kg, -0.5, 311, 0.4, -9, 1)]) {
      const p = pick(k);
      for (const a of [p.first, p.second]) assert.equal(ANIMALS.entries[a].cells > 0, drawn, `${kg} kg drawn as ${name(a)}`);
    }
  }
});

test('the animals that have sprites are those of a size that is shown, the others have an icon alone', () => {
  for (const e of ANIMALS.entries.slice(0, ANIMALS.animal_count)) assert.equal(e.cells > 0, drawnKind(LIBRARY.find(a => a.name === e.name).kg), e.name);
});
