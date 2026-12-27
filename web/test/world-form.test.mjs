// The form's URL choices reach the world and the Wasm shape codes unchanged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const plain = n => readFileSync(new URL(`../dist/.js/${n}.js`, import.meta.url), 'utf8').replace(/^import .*$/gm, '').replace(/^export \{\};$/gm, '').replace(/^export /gm, '');

const fields = Object.fromEntries(['seed', 'size', 'variety', 'band', 'shape', 'weather', 'cold-roster', 'reduced', 'adaptive', 'reference-year'].map(id => [id, {
  dataset: {}, value: '', innerHTML: '', output: { textContent: '' },
  querySelector(selector) {
    if (selector === 'output') return this.output;
    const value = this.innerHTML.match(/aria-checked="true" data-value="([^"]+)"/)?.[1];
    return value === undefined ? null : { dataset: { value } };
  },
}]));
const document = { getElementById: id => fields[id] };
const route = JSON.parse(readFileSync(new URL('../src/alpine-route.json', import.meta.url)));
const warmRoutes = JSON.parse(readFileSync(new URL('../src/warm-routes.json', import.meta.url)));
const routes = [{ ...route, name: 'Alpine Lake' }, ...warmRoutes];
const code = ['layout', 'shape', 'earth', 'icons', 'weather', 'choices', 'world-form'].map(plain).join('\n');
const { fillForm, readForm, referenceYearAsked, SHAPE_CODE, WEATHERS } = new Function('routes', 'document', 'matchMedia', `${code}\nreturn { fillForm, readForm, referenceYearAsked, SHAPE_CODE, WEATHERS };`)(routes, document, () => ({ matches: false }));

test('the reference is unavailable before the controls have been populated', () => {
  assert.equal(referenceYearAsked(), null);
});

test('the default and each URL shape reach the world with the matching Wasm code', () => {
  for (const [query, shape, code] of [['', 'Highlands', 2], ['highlands', 'Highlands', 2], ['dunes', 'Dunes', 3], ['drawn', 'Drawn', 1], ['one', 'One', 0], ['unknown', 'Highlands', 2]]) {
    fillForm(new URLSearchParams(query ? `shape=${query}` : ''));
    assert.equal(readForm().shape, shape);
    assert.equal(SHAPE_CODE[shape], code);
  }
});

test('climate presets and shape are independent', () => {
  for (const [band, name] of [['0,22', 'Tropical'], ['18,35', 'Subtropical']]) {
    for (const shape of ['dunes', 'highlands']) {
      fillForm(new URLSearchParams(`band=${band}&shape=${shape}`));
      assert.deepEqual(readForm().band, band.split(',').map(Number));
      assert.equal(readForm().shape, shape === 'dunes' ? 'Dunes' : 'Highlands');
      assert.match(fields.band.innerHTML, new RegExp(`data-value="${band}"[^>]*>(?:(?!</button>).)*<b>${name}</b>`));
    }
  }
});

test('weather choices preserve the URL and Wasm code', () => {
  fillForm(new URLSearchParams());
  assert.deepEqual(readForm().band, [20, 65]);
  for (const [query, weather, code] of [['', 'strong', 0], ['strong', 'strong', 0], ['soft', 'soft', 1], ['continental', 'continental', 2], ['unknown', 'strong', 0]]) {
    fillForm(new URLSearchParams(query ? `weather=${query}` : ''));
    assert.equal(readForm().weather, weather);
    assert.equal(WEATHERS.find(w => w.value === weather).code, code);
  }
});

test('climate, shape and weather remain independent', () => {
  fillForm(new URLSearchParams('band=18,35&shape=one&weather=continental'));
  assert.deepEqual(readForm().band, [18, 35]);
  assert.equal(readForm().shape, 'One');
  assert.equal(readForm().weather, 'continental');
  fillForm(new URLSearchParams('band=0,22&shape=dunes&weather=soft'));
  assert.deepEqual(readForm().band, [0, 22]);
  assert.equal(readForm().shape, 'Dunes');
  assert.equal(readForm().weather, 'soft');
});

test('the surveyed month is optional and follows only its own starting mix and settings', () => {
  const w = route.world;
  const q = new URLSearchParams({ seed: w.seed, size: w.size, band: w.band.join(','), shape: w.shape, weather: w.weather, variety: w.variety });
  fillForm(q);
  assert.equal(readForm().coldRoster, false);
  assert.equal(fields['reference-year'].disabled, true);
  q.set('coldRoster', '1');
  fillForm(q);
  assert.equal(fields['reference-year'].disabled, false);
  assert.equal(referenceYearAsked(), null);
  fields['reference-year'].checked = true;
  assert.equal(referenceYearAsked(), w.at);
  fields.seed.value = String(w.seed + 1);
  assert.equal(referenceYearAsked(), null);
  fillForm(new URLSearchParams());
  assert.equal(fields['reference-year'].checked, false);
});


test('each reference year requires its own full settings and clears on a change', () => {
  for (const r of routes) {
    const w = r.world;
    fillForm(new URLSearchParams({ seed: w.seed, size: w.size, band: w.band.join(','), shape: w.shape, weather: w.weather, variety: w.variety, coldRoster: w.coldRoster ? '1' : '0' }));
    assert.equal(fields['reference-year'].disabled, false);
    assert.equal(referenceYearAsked(), null);
    fields['reference-year'].checked = true;
    assert.equal(referenceYearAsked(), w.at);
    fields.seed.value = String(w.seed + 1);
    assert.equal(referenceYearAsked(), null);
  }
});


test('reduced detail is optional, preserves variety, and cannot use a reference year', () => {
  const w = route.world;
  const q = new URLSearchParams({ seed: w.seed, size: w.size, band: w.band.join(','), shape: w.shape, weather: w.weather, variety: w.variety, coldRoster: '1' });
  fillForm(q);
  assert.equal(readForm().reduced, false);
  q.set('reduced', '1');
  fillForm(q);
  assert.equal(readForm().reduced, true);
  assert.equal(readForm().variety, w.variety);
  assert.equal(fields['reference-year'].disabled, true);
});

test('adaptive cells are independent of reduced detail and cannot use a reference year', () => {
  const w = route.world;
  const q = new URLSearchParams({ seed: w.seed, size: w.size, band: w.band.join(','), shape: w.shape, weather: w.weather, variety: w.variety, coldRoster: '1' });
  for (const reduced of ['0', '1']) {
    for (const adaptive of ['0', '1']) {
      q.set('reduced', reduced); q.set('adaptive', adaptive); fillForm(q);
      assert.equal(readForm().reduced, reduced === '1');
      assert.equal(readForm().adaptive, adaptive === '1');
      assert.equal(fields['reference-year'].disabled, reduced === '1' || adaptive === '1');
    }
  }
  fillForm(new URLSearchParams());
  assert.equal(readForm().adaptive, false);
});
