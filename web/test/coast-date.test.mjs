import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const year = new Function('COAST_BUILD', 'location', 'YEAR_MONTHS', plain('coast-date') + '\nreturn coastYear;');
test('only a new world on the crossing route asks the worker for the shoreline month', () => {
  assert.equal(year(true, { search: '?site=crossing' }, 12), 248 / 12);
  for (const search of ['?site=crossing&world=island.gz', '?site=east', '']) assert.equal(year(true, { search }, 12), null);
  assert.equal(year(false, { search: '?site=crossing' }, 12), null);
});

test('month controls hold the camera route fixed and never override a saved world', () => {
  for (const [month, target] of [['previous', 247], ['recorded', 248], ['next', 249], ['unrecognised', 248]]) {
    for (const mode of ['baseline', 'light', 'cache', 'matched']) {
      const search = '?site=crossing&month=' + month + '&mode=' + mode;
      assert.equal(year(true, { search }, 12), target / 12);
      assert.equal(year(true, { search: search + '&world=island.gz' }, 12), null);
      assert.equal(year(false, { search }, 12), null);
    }
  }
});
