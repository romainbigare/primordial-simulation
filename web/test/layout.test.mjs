// The numbers the page's two languages hold alike (web/shade/src/layout.rs). Run after `npx tsc -p .`:
// `node --test test/layout.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const code = ['layout', 'fields', 'earth', 'kind_row', 'lattices'].map(plain).join('\n');
const page = new Function(`${code}\nreturn { LATTICES, COVER_LATTICES, FIELD, FIELD_LAYERS, PLACES_LAYER, DEAD_LAYER, PATCH_FIELDS, TABLE_DEAD_WORDS };`)();

test('the page has the lattices of marks the shaders have', () => {
  assert.equal(page.LATTICES.length, page.COVER_LATTICES);
});

test('the layers of the cover field follow the lattices, one after the other', () => {
  const named = Object.values(page.FIELD);
  assert.deepEqual(named, named.map((_, i) => page.COVER_LATTICES + i));
  assert.equal(page.FIELD_LAYERS, page.COVER_LATTICES + named.length);
  assert.equal(page.DEAD_LAYER, page.PLACES_LAYER + 3);
  assert.equal(page.PATCH_FIELDS, page.DEAD_LAYER + page.TABLE_DEAD_WORDS);
});
