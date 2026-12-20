// The form's URL choices reach the world and the Wasm shape codes unchanged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const fields = Object.fromEntries(['seed', 'size', 'variety', 'band', 'shape', 'weather'].map(id => [id, {
  dataset: {}, value: '', innerHTML: '', output: { textContent: '' },
  querySelector(selector) {
    if (selector === 'output') return this.output;
    const value = this.innerHTML.match(/aria-checked="true" data-value="([^"]+)"/)?.[1];
    return { dataset: { value } };
  },
}]));
const document = { getElementById: id => fields[id] };
const code = ['layout', 'shape', 'earth', 'icons', 'choices', 'world-form'].map(plain).join('\n');
const { fillForm, readForm, SHAPE_CODE } = new Function('document', 'matchMedia', `${code}\nreturn { fillForm, readForm, SHAPE_CODE };`)(document, () => ({ matches: false }));

test('the default and each URL shape reach the world with the matching Wasm code', () => {
  for (const [query, shape, code] of [['', 'Highlands', 2], ['highlands', 'Highlands', 2], ['drawn', 'Drawn', 1], ['one', 'One', 0], ['unknown', 'Highlands', 2]]) {
    fillForm(new URLSearchParams(query ? `shape=${query}` : ''));
    assert.equal(readForm().shape, shape);
    assert.equal(SHAPE_CODE[shape], code);
  }
});
