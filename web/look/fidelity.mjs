// Capture settled views of one saved world, or compare two captures pixel by pixel.
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import * as P from './page.mjs';
import { pixelMetrics } from './fidelity-metrics.mjs';
import { checkManifests } from './fidelity-manifest.mjs';

const VIEWS = [
  { name: 'wide', x: 16, y: 16, mpp: 300, real: 0 },
  { name: 'intermediate', x: 26.53, y: 14.63, mpp: 40, real: 0 },
  { name: 'middle', x: 26.53, y: 14.63, mpp: 4, real: 0 },
  { name: 'river', x: 26.53, y: 14.63, mpp: 0.18, real: 0 },
  { name: 'vegetation', x: 26.53, y: 14.625, mpp: 0.05, real: 0 },
];
const PX = 216;
/** Maximum mean RGB channel difference across a picture and a 16px tile, in 255 steps. */
const MEAN_LIMIT = 1, TILE_LIMIT = 4;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

async function capture(world, out) {
  world = resolve(world); out = resolve(out);
  mkdirSync(out, { recursive: true });
  rmSync(join(out, 'capture.json'), { force: true });
  mkdirSync(join(P.OUT, 'fidelity'), { recursive: true });
  const bytes = readFileSync(world), worldName = `${digest(bytes)}.bin.gz`;
  copyFileSync(world, join(P.OUT, 'fidelity', worldName));
  // Plates may start before the first camera is set. Hold their clock too, including in
  // reference builds where between.plate reads wall time independently of between.now.
  const siteName = `fidelity-site-${process.pid}`;
  const site = P.site(siteName, null, `
    between.hold(1, 0);
    const plateMoment = between.plate.bind(between);
    between.plate = fire => {
      const { ms, realS } = between.now();
      return { ...plateMoment(fire), ms, realS };
    };
  `);
  const build = digest(readFileSync(join(site, 'index.html')));
  const { server, url } = await P.serve();
  const browser = await P.launch();
  try {
    const page = await P.open(browser, url, siteName, `fidelity/${worldName}`, { px: PX, scale: 1, months: 0 });
    for (const view of VIEWS) {
      console.log(`capture ${view.name}`);
      await P.look(page, view);
      const { waited } = await P.shot(page, join(out, `${view.name}.png`));
      if (waited < 0) throw new Error(`${view.name} did not settle`);
      if (page.errors.length) throw new Error(`page errors: ${page.errors.join('; ')}`);
    }
    writeFileSync(join(out, 'capture.json'), JSON.stringify({ world: digest(bytes), px: PX, scale: 1, months: 0, views: VIEWS, build }, null, 2) + '\n');
  } finally { await browser.close(); server.close(); rmSync(site, { recursive: true, force: true }); }
}

async function compare(reference, candidate, mode = 'threshold') {
  if (!['threshold', 'exact'].includes(mode)) throw new Error('mode must be threshold or exact');
  const a = JSON.parse(readFileSync(join(reference, 'capture.json'))), b = JSON.parse(readFileSync(join(candidate, 'capture.json')));
  checkManifests(a, b);
  const browser = await P.launch();
  let failed = false;
  try {
    const page = await browser.newPage();
    for (const view of VIEWS) {
      const files = [reference, candidate].map(dir => readFileSync(join(dir, `${view.name}.png`)).toString('base64'));
      const result = await page.evaluate(async files => {
        const read = async data => {
          const img = new Image(); img.src = `data:image/png;base64,${data}`; await img.decode();
          const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
          const g = c.getContext('2d'); g.drawImage(img, 0, 0);
          return { width: img.width, height: img.height, data: g.getImageData(0, 0, img.width, img.height).data };
        };
        const [a, b] = await Promise.all(files.map(read));
        if (a.width !== b.width || a.height !== b.height) throw new Error('image sizes differ');
        return { width: a.width, height: a.height, a: Array.from(a.data), b: Array.from(b.data) };
      }, files);
      const metrics = pixelMetrics(result.a, result.b, result.width, result.height);
      console.log(`${view.name}: ${metrics.changed}/${metrics.pixels} changed, max ${metrics.max}/255, mean ${metrics.mean.toFixed(3)}/255, worst 16px tile mean ${metrics.tileMax.toFixed(3)}/255`);
      failed ||= mode === 'exact' ? metrics.changed > 0 : metrics.mean > MEAN_LIMIT || metrics.tileMax > TILE_LIMIT;
    }
  } finally { await browser.close(); }
  if (failed) { console.error(`FAIL: ${mode} pixel limits exceeded; inspect the views before release`); process.exitCode = 1; }
  else console.log(`PASS: ${mode} pixel limits met; inspect the views before release`);
}

const [command, ...args] = process.argv.slice(2);
if (command === 'capture' && args.length === 2) await capture(...args);
else if (command === 'compare' && (args.length === 2 || args.length === 3)) await compare(...args);
else { console.error(`usage: node ${basename(process.argv[1])} capture WORLD.bin.gz OUT | compare REFERENCE CANDIDATE [threshold|exact]`); process.exitCode = 2; }
