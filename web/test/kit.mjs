// What the page's node tests share: the compiled modules as the page holds them, and the animals as a bake would write them.
import { readFileSync } from 'node:fs';

/** A compiled module as the page holds it: one scope, imports and exports taken out (build.mjs `plain`). */
export const plain = n => readFileSync(new URL(`../dist/.js/${n}.js`, import.meta.url), 'utf8').replace(/^import .*$/gm, '').replace(/^export \{\};$/gm, '').replace(/^export /gm, '');
/** Baked animals: the library's lengths, as a bake would write them. */
const LENGTHS = { tortoise: 0.5, lizard: 0.15, mouse: 0.1, monitor: 1.0, squirrel: 0.4, rabbit: 0.45, wolf: 1.4, hyena: 1.3, gazelle: 1.1, roe_deer: 1.2, fallow_deer: 1.5, white_tail: 1.7, red_deer: 2.1, sheep: 1.2, ibex: 1.3, boar: 1.5, cow: 2.3, bison: 3.0, wildebeest: 2.1, horse: 2.4, grizzly: 2.0, tiger: 2.5, goat: 1.1, pig: 1.4, donkey: 1.5, chicken: 0.4, ostrich: 1.6, red_fox: 1.0, giraffe: 3.2, elephant: 4.5 };
export const BAKED = Object.entries(LENGTHS);
export const ANIMALS = { entries: BAKED.map(([name, length_m]) => ({ name, length_m, walk: 4, graze: true })) };
