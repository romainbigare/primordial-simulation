// Capture named landscapes with the picture tool and lay out colour and greyscale sheets.
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import * as P from './page.mjs';
import { lab, sheet } from './lab.mjs';
import { worlds, dates } from './worlds.mjs';

const specs = JSON.parse(readFileSync(new URL('./scenes.json', import.meta.url)));
const selections = {
  alpine_lake: ['lake', 'inlet', 'massif', 'crags'],
  tropical_cove: ['cove', 'strand', 'swash', 'canopy'],
  highlands: ['island', 'range', 'plateau', 'gorge'],
  dunes: ['island', 'west', 'ridges', 'crest'],
};
const zoom = [40, 12, 3, 0.3];
const args = process.argv.slice(2), unlabelled = args.includes('--unlabelled');
const positional = args.filter(arg => arg !== '--unlabelled');
const out = resolve(positional[0] ?? '../out/look/landscape-sheets');
const px = Number(positional[1] ?? 400);
if (!Number.isInteger(px) || px < 1) throw new Error('Picture size must be a positive integer');
mkdirSync(out, { recursive: true });
const hash = data => createHash('sha256').update(data).digest('hex');
function hashTree(dir) {
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  return hash(entries.map(e => `${e.name}:${e.isDirectory() ? hashTree(join(dir, e.name)) : hash(readFileSync(join(dir, e.name)))}`).join('\n'));
}
const input = hash(JSON.stringify({ px, unlabelled, selections, zoom, specs, dist: hashTree(process.env.LOOK_DIST ?? join(P.ROOT, 'web/dist')), page: hash(readFileSync(new URL('./page.mjs', import.meta.url))), frame: hash(readFileSync(new URL('./frame-check.mjs', import.meta.url))) }));
const manifestPath = join(out, 'landscape-sheets.json');
const previous = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : null;
if (previous && previous.input !== input) throw new Error('Existing manifest has different inputs; choose a new output directory');


async function grey(page, png) {
  const b64 = await page.evaluate(async data => {
    const image = new Image(); image.src = `data:image/png;base64,${data}`; await image.decode();
    const canvas = new OffscreenCanvas(image.width, image.height), ctx = canvas.getContext('2d');
    ctx.filter = 'grayscale(1)'; ctx.drawImage(image, 0, 0);
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    return await new Promise(ok => { const reader = new FileReader(); reader.onload = () => ok(reader.result.split(',')[1]); reader.readAsDataURL(blob); });
  }, png.toString('base64'));
  return Buffer.from(b64, 'base64');
}

async function main() {
  P.site('site-landscape-sheets');
  const { server, url } = await P.serve(), browser = await P.launch();
  const manifest = { input, px, unlabelled, scenes: previous?.scenes ?? [], errors: [], previousErrors: [...(previous?.previousErrors ?? []), ...(previous?.errors ?? [])] };
  const save = () => writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  try {
    const canvas = await lab(browser), landscape = [], zoomItems = [], captured = new Map();
    let page;
    for (const [name, names] of Object.entries(selections)) {
      const set = specs.sets[name], world = specs.worlds[set.world];
      const saved = worlds(set.world, world, dates(world))[world.at];
      const worldHash = hash(readFileSync(join(P.OUT, saved)));
      let errorStart = page?.errors.length ?? 0, opened = false;
      const capture = async (scene, mpp, group) => {
        const filename = `${name}_${scene.name}_${mpp}.png`;
        const label = `${name} / ${scene.name} / ${mpp} m/px`;
        if (captured.has(filename)) { group.push({ label, png: captured.get(filename) }); return; }
        const prior = manifest.scenes.find(s => s.file === filename && s.worldHash === worldHash);
        if (prior && existsSync(join(out, filename))) {
          const png = readFileSync(join(out, filename));
          if (hash(png) === prior.pngHash) { captured.set(filename, png); group.push({ label, png }); console.log(`reused ${label}`); return; }
        }
        if (!opened) {
          errorStart = page?.errors.length ?? 0;
          if (page) await P.reopen(page, `${url}/${saved}`, world.step ?? 1);
          else page = await P.open(browser, url, 'site-landscape-sheets', saved, { px, months: world.step ?? 1 });
          opened = true;
          if (unlabelled) await page.evaluate(() => { window.__ew.herdSet.badges = false; });
          if (page.errors.length > errorStart) throw new Error(`Page errors opening ${name}: ${page.errors.slice(errorStart).join('; ')}`);
        }
        await P.look(page, { x: scene.at[0], y: scene.at[1], mpp });
        const { png, waited } = await P.shot(page, join(out, filename));
        if (page.errors.length > errorStart) throw new Error(`Page errors capturing ${label}: ${page.errors.slice(errorStart).join('; ')}`);
        captured.set(filename, png);
        group.push({ label, png });
        manifest.scenes = manifest.scenes.filter(s => s.file !== filename);
        manifest.scenes.push({ set: name, scene: scene.name, about: scene.about, at: scene.at, mpp, file: filename, waited, worldHash, pngHash: hash(png) });
        save();
        console.log(label);
      };
      for (const sceneName of names) {
        const scene = set.scenes.find(s => s.name === sceneName);
        if (!scene) throw new Error(`Missing scene ${name}/${sceneName}`);
        await capture(scene, (scene.views ?? set.views)[0], landscape);
      }
      if (name === 'alpine_lake') {
        const scene = set.scenes.find(s => s.name === 'lake');
        for (const mpp of zoom) await capture(scene, mpp, zoomItems);
      }
      if (opened) manifest.errors.push(...page.errors.slice(errorStart).map(error => ({ set: name, error })));
      save();
    }
    for (const [name, items] of [['landscapes', landscape], ['zoom', zoomItems]]) {
      writeFileSync(join(out, `${name}-colour.png`), await sheet(canvas, items, 4));
      const greys = [];
      for (const item of items) greys.push({ ...item, png: await grey(canvas, item.png) });
      writeFileSync(join(out, `${name}-greyscale.png`), await sheet(canvas, greys, 4));
    }
    save();
    if (manifest.errors.length) throw new Error(`${manifest.errors.length} page errors; see landscape-sheets.json`);
  } catch (error) {
    manifest.errors.push({ error: String(error) });
    throw error;
  } finally {
    save();
    await browser.close(); server.close();
  }
}
await main();
