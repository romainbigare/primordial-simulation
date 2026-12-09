// The numbers the page's TypeScript and its WGSL both hold (web/src/shader-consts.ts) agree with the shaders' own text.
// Run after `npx tsc -p .` (`npm run build` deletes the compiled modules): `node --test test/shader-consts.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plain } from './kit.mjs';

const consts = new Function(`${plain('shader-consts')}\nreturn { KEYS_ACROSS, KEY_TEXELS, ANIMAL_CODE, SHADOW_REACH, TRAIL_SEGS, KEYS_BINDING, ANIMALS_BINDING };`)();
const wgsl = file => readFileSync(new URL(`../shaders/${file}`, import.meta.url), 'utf8');
/** The value of `const NAME = value;` in a shader. */
const valueOf = (file, name) => Number(new RegExp(`^const ${name} = ([0-9.]+);`, 'm').exec(wgsl(file))?.[1]);

test('the shaders hold the numbers shader-consts.ts holds', () => {
  for (const [file, names] of [['members.wgsl', ['KEYS_ACROSS', 'KEY_TEXELS', 'ANIMAL_CODE']], ['lib/herd_marks.wgsl', ['SHADOW_REACH']], ['lib/trail.wgsl', ['TRAIL_SEGS']]]) {
    for (const name of names) assert.equal(valueOf(file, name), consts[name], `${name} in ${file}`);
  }
  assert.equal(Number(/@group\(0\) @binding\((\d+)\) var keys:/.exec(wgsl('members.wgsl'))?.[1]), consts.KEYS_BINDING, 'the key texture binding');
  assert.equal(Number(/@group\(0\) @binding\((\d+)\) var animals_tex:/.exec(wgsl('lib/herd_marks.wgsl'))?.[1]), consts.ANIMALS_BINDING, 'the animals texture binding');
});
