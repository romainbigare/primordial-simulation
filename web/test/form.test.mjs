// The crown form of a kind from its genes (web/src/form.ts). Run after `npx tsc -p .` (`npm run build` deletes the compiled
// modules): `node --test test/form.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const code = ['earth', 'form'].map(plain).join('\n');
const { formOf } = new Function(`${code}\nreturn { formOf };`)();
const PALM = 6;
// The genes of a kind: capture area per kg (log10 m²/kg), frost gene (K), moisture gene, seeds' share.
const kind = (leaf, frost, moist = -0.1, seed = 0.05) => ({ leaf, frost, moist, seed });

test('a kind hardy to frost is never a palm, a strongly tender thick-leaved one is', () => {
  for (const frost of [243, 250, 258, 262]) {
    for (const leaf of [-0.2, 0, 0.1, 0.3]) assert.notEqual(formOf(kind(leaf, frost)).form, PALM);
  }
  const palm = formOf(kind(0, 266));
  assert.equal(palm.form, PALM);
  assert.equal(palm.sure, 1);
});
