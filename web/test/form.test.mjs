// The crown form of a kind from its genes (web/src/form.ts). Run after `npx tsc -p .` (`npm run build` deletes the compiled
// modules): `node --test test/form.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const code = ['earth', 'form'].map(plain).join('\n');
const { formOf } = new Function(`${code}\nreturn { formOf };`)();
const [ROUND, CONE, COLUMN, UMBRELLA, TIERED, LOBED, PALM] = [0, 1, 2, 3, 4, 5, 6];
// The genes of a kind: capture area per kg (log10 m²/kg), frost gene (K), moisture gene, seeds' share.
const kind = (leaf, frost, moist = -0.2, seed = 0.05) => ({ leaf, frost, moist, seed });

// Palms die at −2 to −8 °C, the hardiest (Trachycarpus) at about −15 °C (258 K).
test('a kind hardy to frost is never a palm, a strongly tender thick-leaved one is', () => {
  for (const frost of [243, 250, 258]) {
    for (const leaf of [-0.2, 0, 0.1, 0.3]) assert.notEqual(formOf(kind(leaf, frost)).form, PALM);
  }
  const palm = formOf(kind(0, 266));
  assert.equal(palm.form, PALM);
  assert.equal(palm.sure, 1);
});

test('among hardy kinds the leaves, the ground and the seeds choose the form, not how hardy', () => {
  const hardy = [
    [kind(-0.1, 243), CONE],                  // thick leaves: a spruce or fir
    [kind(0.2, 243), ROUND],                  // thin leaves: an oak, a beech, a maple
    [kind(0.2, 243, -0.02), LOBED],           // thin leaves on wet ground: a willow, an alder
    [kind(0.15, 243, -0.2, 0.08), COLUMN],    // seedy: a pioneer birch or poplar
    [kind(-0.1, 243, -0.6), TIERED],          // thick leaves on dry ground: a pine
  ];
  for (const [k, form] of hardy) {
    for (const frost of [230, 243, 250]) assert.equal(formOf({ ...k, frost }).form, form, JSON.stringify({ ...k, frost }));
  }
});

test('a dry kind of mild frost is a pine, a fully tender one an umbrella', () => {
  assert.equal(formOf(kind(-0.3, 262, -1)).form, TIERED);
  assert.equal(formOf(kind(-0.3, 266, -1)).form, UMBRELLA);
});
