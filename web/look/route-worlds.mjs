// Grow the page's exact route dates with the shipping core, independently of native floating-point libraries.
import { buildSync } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startCore } from '../src/core-memory.ts';

const [directory, ...wanted] = process.argv.slice(2);
if (!directory) throw Error('usage: node look/route-worlds.mjs NEW_OUT [alpine-lake south-shore ...]');
const web = dirname(dirname(fileURLToPath(import.meta.url)));
const { outputFiles } = buildSync({
  stdin: { resolveDir: web, contents: `
    export { routes } from './src/explore-route';
    export { SHAPE_CODE } from './src/shape';
    export { WEATHERS } from './src/weather';
  ` },
  bundle: true, platform: 'node', format: 'esm', write: false
});
const { routes, SHAPE_CODE, WEATHERS } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
const wasm = readFileSync(join(web, 'dist/ew.wasm'));
const hash = data => createHash('sha256').update(data).digest('hex');
const id = route => route.name.toLowerCase().replaceAll(' ', '-');
const names = routes.map(id);
if (wanted.some(n => !names.includes(n))) throw Error('choose from ' + names.join(', '));
const out = resolve(directory);
mkdirSync(out);
const manifest = { wasm: hash(wasm), worlds: [] };
for (const route of routes) {
  const key = id(route);
  if (wanted.length && !wanted.includes(key)) continue;
  const { seed, size, shape, band, weather, variety, coldRoster, at } = route.world;
  const shapeCode = Object.entries(SHAPE_CODE).find(([k]) => k.toLowerCase() === shape.toLowerCase())?.[1];
  const weatherCode = WEATHERS.find(w => w.value === weather)?.code;
  if (shapeCode === undefined || weatherCode === undefined || !Number.isInteger(at * 12)) throw Error('invalid route ' + key);
  const w = startCore(new WebAssembly.Module(wasm), 2 ** 32);
  const run = code => {
    if (code !== 0) throw Error('core rejected job for ' + key);
    while (w.work_step() !== 1) { /* drain this job before starting the next */ }
  };
  run(w.new_world(seed, size, ...band, shapeCode, variety, weatherCode, Number(coldRoster), 0, 0));
  for (let month = 0; month < at * 12; month++) run(w.month());
  if (Math.abs(w.year() - at) > 1e-6) throw Error('wrong date for ' + key + ': ' + w.year());
  const offset = w.save_world(), bytes = new Uint8Array(w.memory.buffer, offset, w.out_len());
  const file = key + '.bin.gz';
  writeFileSync(join(out, file), bytes);
  manifest.worlds.push({ name: route.name, settings: route.world, file, sha256: hash(bytes) });
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(file, w.year(), bytes.length);
}
