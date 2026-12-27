// What a lake that is not dug says (god-answers.ts `paintWhy`, the core's `Undug`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';

const load = async entry => {
  const built = buildSync({ entryPoints: [new URL(entry, import.meta.url).pathname], bundle: true, format: 'esm', platform: 'node', write: false });
  return import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`);
};
const { godClasses } = await load('../src/god-tools.ts');
const { paintWhy } = await load('../src/god-answers.ts');

test('a lake that is not dug says why in plain words', () => {
  const lake = godClasses(() => []).flatMap(c => c.categories).flatMap(c => c.tools).find(t => t.label === 'Lake');
  const said = why => paintWhy(lake, { cells: [], changed: false, why });
  assert.match(said('Drains'), /falls to the sea/);
  assert.match(said('Open'), /open water/);
  assert.equal(said('NoWay'), 'No lake can be dug here.');
  assert.equal(said(''), 'No lake can be dug here.');
  assert.equal(paintWhy(lake, { cells: [], changed: true, why: '' }), '');
});
