// Inlines the compiled modules (dist/.js), the shaders (dist/.shaders.json, written by web/shade from web/shaders) and
// style.css into one self-contained dist/index.html.
import { readFileSync, writeFileSync, rmSync, copyFileSync, readdirSync, mkdirSync } from 'node:fs';
import { execSync } from 'node:child_process';

const order = ['data', 'errors', 'between', 'cost', 'trace', 'fields', 'earth', 'style', 'form', 'kind_row', 'lattices', 'paint', 'canopy', 'kinds_before', 'gpu', 'gpu-webgl2', 'detail', 'field-window', 'ground', 'flood-state', 'flood-felling', 'land', 'flood-course', 'burns', 'shader-consts', 'fire', 'gesture', 'pace', 'ticks', 'beat', 'map', 'charts', 'live', 'textures', 'vegetation', 'animal-form', 'walk/walk-types', 'walk/walk-search', 'walk/walk-nav-law', 'walk/walk-nav', 'walk/walk-nav-world', 'kills', 'walk/walk-seed', 'walk/walk-budget', 'walk/walk-kinds', 'walk/walk-layout', 'walk/walk-census', 'herds', 'walk/walk-route', 'walk/walk-spec', 'walk/walk-day', 'walk/walk-places', 'walk/walk-bouts', 'walk/walk-group', 'walk/walk-lattice', 'walk/walk-trail-lines', 'walk/walk-trails', 'walk/walk-chase', 'walk/walk-chases', 'walk/walk-timetable', 'trail-book', 'walk/walk-keys', 'herd-places', 'herd-layout', 'timelapse', 'creatures', 'live-pass', 'flames', 'flood-live', 'body-types', 'body-places', 'body-slain', 'bodies', 'herd-badges', 'lapse-field', 'lapse-view', 'animals-panel', 'slots', 'soil', 'icons', 'sheet-drag', 'panels', 'god-types', 'jolt', 'god-fire', 'brush-overlay', 'brush-fire', 'god-wave', 'brush-wave', 'god-draw', 'brush-meteor', 'meteor', 'brush-storm', 'storm', 'god-controls', 'god-list', 'god-menu', 'god-paint', 'god-brushwork', 'god-pointer', 'god-floods', 'god-run', 'god-view', 'god', 'god-tools', 'front', 'timeline', 'choices', 'world-form', 'inspect', 'pictures', 'layer-tiles', 'numbers', 'boot', 'speed', 'save-file', 'debug-zip', 'debug-shot', 'debug-report', 'debug-watch', 'debug', 'main'];
// A module as plain script: its imports and exports taken out (the modules share one scope).
const plain = n => readFileSync(`dist/.js/${n}.js`, 'utf8').replace(/^import .*$/gm, '').replace(/^export \{\};$/gm, '').replace(/^export /gm, '');
// The live world's two workers (the world's and the ground's tiles') and the detail's (its strips' levels) run on
// their own: the page holds their scripts as text and starts them from Blobs.
const worker = plain('worker'), tiles = plain('tiles-worker'), detail = plain('detail-worker');
// The strips' files of the ground's detail, by group (textures/strips.json, written by the bake tools).
const strips = JSON.parse(readFileSync('textures/strips.json', 'utf8'));
// The animals baked (textures/animals.json, written by the bake tool: animal-form.ts).
const animals = JSON.parse(readFileSync('textures/animals.json', 'utf8'));
// The page's build as `PAGE_BUILD` (debug.ts): the git commit, marked `+changes` where the work tree differs from it.
const commit = (() => {
  try { return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim() + (execSync('git status --porcelain', { encoding: 'utf8' }).trim() ? '+changes' : ''); }
  catch { return 'unknown'; }
})();
// The shaders as `SHADERS` (gpu.ts) and the strips' files as `STRIPS` (detail.ts), ahead of the modules.
// The modules share one scope, so no two may declare the same name (one would take the other's place unseen).
const declared = new Map();
// The names a top-level declaration starting at `from` declares: after `const`, each name before an `=` at depth 0 (`const a = 1, b = [2, 3]`).
const namesFrom = (src, from) => {
  const names = [];
  let depth = 0, quote = '', start = from, i = from;
  const take = end => { const m = /^\s*([\w$]+)\s*(=|$)/.exec(src.slice(start, end)); if (m) names.push(m[1]); };
  for (; i < src.length; i++) {
    const c = src[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; }
    else if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '/' && src[i + 1] === '/') i = src.indexOf('\n', i) - 1;
    else if (c === '/' && src[i + 1] === '*') i = src.indexOf('*/', i) + 1;
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (depth === 0 && (c === ',' || c === ';')) { take(i); start = i + 1; if (c === ';') break; }
  }
  return names;
};
for (const n of order) {
  const src = readFileSync(`dist/.js/${n}.js`, 'utf8');
  const found = [...src.matchAll(/^(?:export )?(?:async )?(?:(?:function\*?|class) ([\w$]+)|(?:const|let|var) )/gm)]
    .flatMap(m => m[1] ? [m[1]] : namesFrom(src, m.index + m[0].length));
  for (const name of found) {
    if (declared.has(name)) throw new Error(`${name} is declared in both ${declared.get(name)}.ts and ${n}.ts: the page's modules share one scope`);
    declared.set(name, n);
  }
}
const js = [`const PAGE_BUILD = ${JSON.stringify(commit)};`, `const SHADERS = ${readFileSync('dist/.shaders.json', 'utf8')};`, `const STRIPS = ${JSON.stringify(strips)};`, `const ANIMALS = ${JSON.stringify(animals)};`, ...order.map(plain)].join('\n');
// The page with `before` ahead of the modules' script (which reads what comes before it as it runs).
const page = before => readFileSync('index.html', 'utf8')
  .replace('<!--CSS-->', () => `<style>\n${readFileSync('style.css', 'utf8')}</style>`)
  .replace('<!--JS-->', () => `${before}<script type="text/plain" id="worker-src">\n${worker}<\/script>\n<script type="text/plain" id="tiles-src">\n${tiles}<\/script>\n<script type="text/plain" id="detail-src">\n${detail}<\/script>\n<script>\n(() => {\n${js}\n})();\n</script>`);
const html = page('');
writeFileSync('dist/index.html', html);
// `node build.mjs world.ewf.gz` also writes dist/standalone.html with the world embedded.
const embed = process.argv[2];
if (embed) writeFileSync('dist/standalone.html',
  page(`<script type="application/octet-stream" id="world-data">${readFileSync(embed).toString('base64')}</script>\n`));
// The ground's photographs and plants, beside the page, with their smaller sides (`name@side.ext`, detail.ts).
const sized = readdirSync('textures');
for (const f of Object.values(strips).flat()) {
  const [stem, ext] = [f.replace(/\.[a-z]+$/, ''), f.slice(f.lastIndexOf('.'))];
  for (const g of [f, ...sized.filter(n => n.startsWith(`${stem}@`) && n.endsWith(ext))]) copyFileSync(`textures/${g}`, `dist/${g}`);
}
// The animals' icons (textures/animal-icons.png, written by textures/bake/icons.py), beside the page.
copyFileSync('textures/animal-icons.png', 'dist/animal-icons.png');
// God mode's pictures (god-list.ts, god-controls.ts), beside the page in `god/`: each tool's and each starting kind's.
mkdirSync('dist/god', { recursive: true });
for (const f of readdirSync('textures/god').filter(n => n.endsWith('.jpg'))) copyFileSync(`textures/god/${f}`, `dist/god/${f}`);
rmSync('dist/.js', { recursive: true });
rmSync('dist/.shaders.json');
console.log(`dist/index.html ${(html.length / 1024).toFixed(1)} KB`);
