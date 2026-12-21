import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const year = new Function('COAST_BUILD', 'location', 'YEAR_MONTHS', plain('coast-date') + '\nreturn coastYear;');
test('only a new world on the crossing route asks the worker for the shoreline month', () => {
  assert.equal(year(true, { search: '?site=crossing' }, 12), 248 / 12);
  for (const search of ['?site=crossing&world=island.gz', '?site=east', '']) assert.equal(year(true, { search }, 12), null);
  assert.equal(year(false, { search: '?site=crossing' }, 12), null);
});
