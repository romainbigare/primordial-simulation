// What the page's node tests share: the compiled modules as the page holds them, and the animals as a bake would write them.
import { readFileSync } from 'node:fs';

/** A compiled module as the page holds it: one scope, imports and exports taken out (build.mjs `plain`). */
export const plain = n => readFileSync(new URL(`../dist/.js/${n}.js`, import.meta.url), 'utf8').replace(/^import .*$/gm, '').replace(/^export \{\};$/gm, '').replace(/^export /gm, '');
/** The baked animals, as the bake wrote them (`textures/animals.json`). */
export const ANIMALS = JSON.parse(readFileSync(new URL('../textures/animals.json', import.meta.url), 'utf8'));
export const BAKED = ANIMALS.entries.map(e => [e.name, e.length_m]);
