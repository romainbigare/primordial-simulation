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
export function assemble(dist, out, variants, statics, { lift = false, stubbed = false, extra = [] } = {}) {
  mkdirSync(out, { recursive: true });
  cpSync(dist, out, { recursive: true });
  let html = readFileSync(join(dist, 'index.html'), 'utf8');
  const at = html.lastIndexOf(SCRIPT_END);
  if (at < 0) throw new Error('the page has no script end');
  const stub = `for (const [n, p] of Object.entries(SHADERS)) if (!['backdrop', 'plates', 'land'].includes(n)) SHADERS[n] = { ...p, vertex: '#version 300 es\\nvoid main() { gl_Position = vec4(0.0); }\\n', fragment: '#version 300 es\\nprecision highp float;\\n' + Array.from({ length: p.targets ?? 1 }, (_, k) => 'layout(location = ' + k + ') out vec4 o' + k + ';').join('\\n') + '\\nvoid main() { ' + Array.from({ length: p.targets ?? 1 }, (_, k) => 'o' + k + ' = vec4(0.0);').join(' ') + ' }\\n' };\n`;
  const bench = `window.__gcVariants=${JSON.stringify(variants)};\nwindow.__gcPlaces=${JSON.stringify(places())};\nwindow.__gcStatics=${JSON.stringify(statics)};\nwindow.__gcParts=${JSON.stringify(partNames())};\nwindow.__gcTables=${text('report.js').replace(/^\/\/.*\n/gm, '')};\nwindow.__ev=s=>eval(s);\n${text('bench.js')}\n${extra.map(text).join('\n')}`;
  html = html.slice(0, at) + (lift ? EARLY_LIFT : '') + (stubbed ? stub : '') + HOOKS + bench + '\n' + html.slice(at);
  writeFileSync(join(out, 'index.html'), html);
}

// node web/look/ground-cost/dist.mjs OUT_DIR [VARIANTS_DIR]: the bench page into OUT_DIR from web/dist (built first) and the variants (made by variants.mjs into VARIANTS_DIR, or here).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [out, second] = process.argv.slice(2);
  // `parts`: the page with the check of the ground program's variants (parts.js) in place of the part bench's cut programs.
  if (second === 'parts') assemble(join(HERE, '../../dist'), out, {}, {}, { extra: ['parts.js'] });
  else {
    const { build } = await import('./variants.mjs');
    const { variants, sizes } = build(second ?? join(out, '.variants'));
    assemble(join(HERE, '../../dist'), out, variants, sizes);
  }
  console.log(`bench page: ${join(out, 'index.html')}`);
}
