// The takers' table the page hands the GPU (web/src/herds.ts) and the shader that reads it (web/shaders/lib/herd_marks.wgsl): the
// numbers both write must agree. Run after `npx tsc -p .` (`npm run build` deletes the compiled modules): `node --test test/herds.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const plain = n => readFileSync(new URL(`../dist/.js/${n}.js`, import.meta.url), 'utf8').replace(/^import .*$/gm, '').replace(/^export \{\};$/gm, '').replace(/^export /gm, '');
const shader = readFileSync(new URL('../shaders/lib/herd_marks.wgsl', import.meta.url), 'utf8');
/** The integer a WGSL `const NAME = <integer>;` declares. */
const wgsl = name => {
  const m = shader.match(new RegExp(`^const ${name} = (\\d+);`, 'm'));
  assert.ok(m, `herd_marks.wgsl declares no integer const ${name}`);
  return +m[1];
};
const herds = new Function(`${['data', 'fields', 'earth', 'animal-form', 'herds'].map(plain).join('\n')}\nreturn { WINDOW, SLOTS, SLOT_TEXELS, SITES_SIDE };`)();

test('the squares, slots and texels of the table are the shader\'s', () => {
  assert.equal(herds.WINDOW, wgsl('WINDOW'));
  assert.equal(herds.SLOTS, wgsl('SLOTS'));
  assert.equal(herds.SLOT_TEXELS, wgsl('SLOT_TEXELS'));
});

test('the uniform of the takers\' table fits the 16 KB every WebGL2 card holds', () => {
  assert.ok(herds.WINDOW * herds.WINDOW * herds.SLOTS * herds.SLOT_TEXELS * 16 + 5 * 16 <= 16384);
});
