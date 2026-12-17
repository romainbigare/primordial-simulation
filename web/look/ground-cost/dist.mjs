// The bench's page: the built page (web/dist/index.html) with the picture tool's hooks (page.mjs `HOOKS`), the variants of the ground program, the places and the
// bench (bench.js) at the end of its script. The one file serves the local run (run.mjs) and the phone (phone.mjs).
import { readFileSync, writeFileSync, mkdirSync, cpSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOOKS, SCRIPT_END, EARLY_LIFT } from '../page.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const text = f => readFileSync(join(HERE, f), 'utf8');
export const places = () => JSON.parse(text('places.json'));
export const partNames = () => ['rivers', 'gullies', 'herbs', 'crowns', 'detail', 'things', 'fire', 'rock', 'water', 'ice', 'colour'];

/** Copy `dist` (the page's folder) to `out` and write its index.html with the bench: `variants` (the JSON of variants.mjs). */
export function assemble(dist, out, variants, statics, { lift = false, extra = '' } = {}) {
  mkdirSync(out, { recursive: true });
  cpSync(dist, out, { recursive: true });
  let html = readFileSync(join(dist, 'index.html'), 'utf8');
  const at = html.lastIndexOf(SCRIPT_END);
  if (at < 0) throw new Error('the page has no script end');
  const bench = `window.__gcVariants=${JSON.stringify(variants)};\nwindow.__gcPlaces=${JSON.stringify(places())};\nwindow.__gcStatics=${JSON.stringify(statics)};\nwindow.__gcParts=${JSON.stringify(partNames())};\nwindow.__gcTables=${text('report.js').replace(/^\/\/.*\n/gm, '')};\nwindow.__ev=s=>eval(s);\n${text('bench.js')}\n${extra}`;
  html = html.slice(0, at) + (lift ? EARLY_LIFT : '') + HOOKS + bench + '\n' + html.slice(at);
  writeFileSync(join(out, 'index.html'), html);
}

// node web/look/ground-cost/dist.mjs OUT_DIR [VARIANTS_DIR]: the bench page into OUT_DIR from web/dist (built first) and the variants (made by variants.mjs into VARIANTS_DIR, or here).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { build } = await import('./variants.mjs');
  const [out, vdir = join(out, '.variants')] = process.argv.slice(2);
  const { variants, sizes } = build(vdir);
  assemble(join(HERE, '../../dist'), out, variants, sizes);
  console.log(`bench page: ${join(out, 'index.html')}`);
}

/** The page of the plates' bench (plates.js: whole plates drawn again by the page's own code, timed, and their bytes kept) in `out`, from `dist` (default web/dist). */
export function assemblePlates(out, dist = join(HERE, '../../dist')) {
  assemble(dist, out, {}, {}, { extra: text('plates.js') });
  // (The covered detail the ground is drawn with, `COVERED_LEAST`, is read from `window.__gpLeast` where it is set: a build of the page for the bench alone.)
  const file = join(out, 'index.html'), html = readFileSync(file, 'utf8'), at = html.replace(/Math\.max\((\w+),COVERED_LEAST\)/, 'Math.max($1,window.__gpLeast??COVERED_LEAST)');
  if (at !== html) writeFileSync(file, at);
}
