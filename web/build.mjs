// Inlines the compiled modules (dist/.js), the shaders (dist/.shaders.json, written by web/shade from web/shaders) and
// style.css into one self-contained dist/index.html.
import { readFileSync, writeFileSync, rmSync, copyFileSync, readdirSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { build } from 'esbuild';
import { landscapeCredits } from './landscape-credits.mjs';

// The page's modules as one script: esbuild follows the imports from `main` and puts the modules in the order they need,
// all in one scope (the picture tool's hooks read the modules' names, so the names are kept: whitespace and syntax are
// minified, identifiers are not, and nothing is dropped as unused: the tool's hooks read some of it).
const MINIFY = { minifyWhitespace: true, minifySyntax: true, treeShaking: false, legalComments: 'none', target: 'es2022' };
const bundlePage = name => build({ define: { COAST_BUILD: String(name === 'coast') }, entryPoints: [`dist/.js/${name}.js`], bundle: true, format: 'esm', write: false, metafile: true, ...MINIFY });
const [bundled, coastal] = await Promise.all(['main', 'coast'].map(bundlePage));
const modules = Object.keys(coastal.metafile.inputs).filter(f => f.endsWith('.js')).map(f => f.replace(/^dist\/\.js\//, '').replace(/\.js$/, ''));
// Workers run from Blobs, each with its own imports and scope.
const script = async name => (await build({ entryPoints: [`dist/.js/${name}.js`], bundle: true, format: 'iife', write: false, ...MINIFY })).outputFiles[0].text;
const [worker, helper, tiles, detail, paths, serviceWorker] = await Promise.all(['worker', 'pool-helper', 'tiles-worker', 'detail-worker', 'path-worker', 'service-worker'].map(script));
// The strips' files of the ground's detail, by group (textures/strips.json, written by the bake tools).
const strips = JSON.parse(readFileSync('textures/strips.json', 'utf8'));
// A strip and its smaller sides share one URL revision. A changed painting
// reaches every device, while unrelated assets stay in the browser cache.
const sized = readdirSync('textures').sort();
function publishStrip(file) {
  const dot = file.lastIndexOf('.'), stem = file.slice(0, dot), ext = file.slice(dot);
  const revision = createHash('sha256');
  for (const name of [file, ...sized.filter(n => n.startsWith(`${stem}@`) && n.endsWith(ext))]) {
    const bytes = readFileSync(`textures/${name}`);
    revision.update(name).update(bytes);
    writeFileSync(`dist/${name}`, bytes);
  }
  return `${file}?v=${revision.digest('hex').slice(0, 16)}`;
}
for (const group of Object.keys(strips)) strips[group] = strips[group].map(publishStrip);
// The animals baked (textures/animals.json, written by the bake tool: animal-form.ts).
const animals = JSON.parse(readFileSync('textures/animals.json', 'utf8'));
// The giant's boot baked (textures/boot.json, written by textures/bake/boot.py: blow.ts).
const boot = JSON.parse(readFileSync('textures/boot.json', 'utf8'));
// The clods of torn turf and the dust baked (textures/clods.json, written by textures/bake/clods.py: air-blow.ts).
const clods = JSON.parse(readFileSync('textures/clods.json', 'utf8'));
// The page's version: the number of the page's build from main (`PAGE_VERSION`, the run's number, set by
// .github/workflows/pages.yml), shown on the loading screen; `dev` for a build made anywhere else.
const version = process.env.PAGE_VERSION ? `v${process.env.PAGE_VERSION}` : 'dev';
copyFileSync('textures/SOURCES.md', 'dist/SOURCES.txt');
writeFileSync('dist/credits.html', landscapeCredits());
// The page's build as `PAGE_BUILD` (debug.ts): the version and the git commit, marked `+changes` where the work tree
// differs from it.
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
for (const n of modules) {
  const src = readFileSync(`dist/.js/${n}.js`, 'utf8');
  const found = [...src.matchAll(/^(?:export )?(?:async )?(?:(?:function\*?|class) ([\w$]+)|(?:const|let|var) )/gm)]
    .flatMap(m => m[1] ? [m[1]] : namesFrom(src, m.index + m[0].length));
  for (const name of found) {
    if (declared.has(name)) throw new Error(`${name} is declared in both ${declared.get(name)}.ts and ${n}.ts: the page's modules share one scope`);
    declared.set(name, n);
  }
}
const js = bundle => [`const PAGE_BUILD = ${JSON.stringify(`${version} ${commit}`)};`, `const SHADERS = ${readFileSync('dist/.shaders.json', 'utf8')};`, `const STRIPS = ${JSON.stringify(strips)};`, `const ANIMALS = ${JSON.stringify(animals)};`, `const BOOT = ${JSON.stringify(boot)};`, `const CLODS = ${JSON.stringify(clods)};`, bundle.outputFiles[0].text].join('\n');
// The page with `before` ahead of the modules' script (which reads what comes before it as it runs).
const page = (before, bundle = bundled) => readFileSync('index.html', 'utf8')
  .replace('<!--VERSION-->', version)
  .replace('<!--CSS-->', () => `<style>\n${readFileSync('style.css', 'utf8') + (bundle === coastal ? readFileSync('coast.css', 'utf8') : '')}</style>`)
  .replace('<!--JS-->', () => `${before}<script type="text/plain" id="worker-src">\n${worker}<\/script>\n<script type="text/plain" id="pool-src">\n${helper}<\/script>\n<script type="text/plain" id="tiles-src">\n${tiles}<\/script>\n<script type="text/plain" id="detail-src">\n${detail}<\/script>\n<script type="text/plain" id="path-src">\n${paths}<\/script>\n<script>\n(() => {\n${js(bundle)}\n})();\n</script>`);
const html = page('');
writeFileSync('dist/index.html', html);
// The service worker beside the page: a browser takes it from an address of its own alone.
writeFileSync('dist/service-worker.js', serviceWorker);
// Recreate the reference terrain before the world form reads the address. Preserve a supplied saved world.
const coastDefaults = 'seed=1&size=32&variety=8&band=20,65&shape=highlands&weather=strong&coldRoster=0&adaptive=0&coarse=0';
writeFileSync('dist/coast.html', page(`<script>{const u=new URL(location.href);for(const [k,v] of new URLSearchParams('${coastDefaults}'))if(!u.searchParams.has(k))u.searchParams.set(k,v);history.replaceState(null,'',u)}</script>`, coastal));
// `node build.mjs world.ewf.gz` also writes dist/standalone.html with the world embedded.
const embed = process.argv[2];
if (embed) writeFileSync('dist/standalone.html',
  page(`<script type="application/octet-stream" id="world-data">${readFileSync(embed).toString('base64')}</script>\n`));
// The animals' packs (textures/animals/, written by textures/bake/animals.cjs), beside the page in `animals/`.
mkdirSync('dist/animals', { recursive: true });
for (const f of readdirSync('textures/animals')) copyFileSync(`textures/animals/${f}`, `dist/animals/${f}`);
// The animals' icons (textures/animal-icons.png, written by textures/bake/icons.py), beside the page.
copyFileSync('textures/animal-icons.png', 'dist/animal-icons.png');
// The giant's boot's atlas (textures/boot.webp), beside the page.
copyFileSync('textures/boot.webp', 'dist/boot.webp');
// The clods' and the dust's atlas (textures/clods.webp), beside the page.
copyFileSync('textures/clods.webp', 'dist/clods.webp');
// God mode's pictures (god-list.ts, god-controls.ts), beside the page in `god/`: each tool's and each starting kind's.
mkdirSync('dist/god', { recursive: true });
for (const f of readdirSync('textures/god').filter(n => n.endsWith('.jpg'))) copyFileSync(`textures/god/${f}`, `dist/god/${f}`);
rmSync('dist/.js', { recursive: true });
rmSync('dist/.shaders.json');
console.log(`dist/index.html ${(html.length / 1024).toFixed(1)} KB`);
