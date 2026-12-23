// Count the actual model sprites selected by the GPU's standing-plant query in saved-world scenes.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import * as P from './page.mjs';
import { sceneData } from './scene-data.mjs';
import { worlds, dates } from './worlds.mjs';

const scenesFile = sceneData();
const specs = JSON.parse(readFileSync(new URL('../textures/bake/sprites.json', import.meta.url)));
const catalog = [];
for (const spec of Object.values(specs)) {
  let family = null;
  for (const entry of spec.sprites) {
    family = entry.set ?? family;
    for (const part of entry.parts ?? [null]) for (const turn of entry.turns ?? [0])
      catalog.push({ family, model: entry.model, part, turn });
  }
}
const variety = Object.fromEntries([...new Set(catalog.map(x => x.family))].map(family => {
  const members = catalog.filter(x => x.family === family);
  return [family, { sprites: members.length, source_models: new Set(members.map(x => x.model)).size, model_parts: new Set(members.map(x => `${x.model}:${JSON.stringify(x.part)}`)).size }];
}));
const count = (items, key) => Object.entries(items.reduce((out, item) => {
  const value = key(item); out[value] = (out[value] ?? 0) + 1; return out;
}, {})).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name, n]) => ({ name, n }));
function summarize(trees) {
  const rows = trees.map(t => ({ ...t, ...catalog[t.sprite] }));
  if (rows.some(t => !t.model)) throw new Error('Sprite index is absent from bake manifest');
  let sameSprite = 0, sameModel = 0, sameFamily = 0, pairs = 0, distanceM = 0;
  for (const a of rows) {
    let nearest = null, distance = Infinity;
    for (const b of rows) if (a !== b) {
      const d = (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
      if (d < distance) { nearest = b; distance = d; }
    }
    if (nearest) {
      pairs++; distanceM += Math.sqrt(distance);
      sameSprite += +(a.sprite === nearest.sprite);
      sameModel += +(a.model === nearest.model && JSON.stringify(a.part) === JSON.stringify(nearest.part));
      sameFamily += +(a.family === nearest.family);
    }
  }
  return { count: rows.length, families: count(rows, t => t.family), models: count(rows, t => `${t.model}${t.part ? ` [${t.part}]` : ''}`), sprites: count(rows, t => `${t.sprite}: ${t.model}${t.part ? ` [${t.part}]` : ''} @ ${t.turn}°`), nearest: { directed_pairs: pairs, same_sprite: sameSprite, same_model_part: sameModel, same_family: sameFamily, mean_distance_m: pairs ? distanceM / pairs : null }, trees: rows };
}

const [output, setName = 'owner', names = '', mppArg = '0.1', diameterArg = '30'] = process.argv.slice(2);
if (!output) throw new Error('usage: node look/asset-audit.mjs OUT [SET [SCENE,SCENE [MPP [DIAMETER_M]]]]');
const mpp = Number(mppArg), diameter = Number(diameterArg), px = 400;
if (!(mpp > 0 && diameter > 0 && diameter <= px * mpp)) throw new Error('diameter must fit in the view');
const named = scenesFile.sets[setName];
if (!named) throw new Error(`Unknown set ${setName}`);
const set = named.like ? { ...scenesFile.sets[named.like], ...named } : named;
const world = scenesFile.worlds[set.world], wanted = names ? names.split(',') : null;
const scenes = set.scenes.filter(s => !wanted || wanted.includes(s.name));
if (!scenes.length || (wanted && scenes.length !== wanted.length)) throw new Error('Unknown or empty scene selection');
const at = worlds(set.world, world, dates(world))[world.at], out = resolve(output);
mkdirSync(out, { recursive: true });
const site = `site-asset-audit-${setName}`;
P.site(site);
const { server, url } = await P.serve(), browser = await P.launch();
try {
  const page = await P.open(browser, url, site, at, { px, months: world.step ?? 1 });
  const report = { set: setName, world: at, world_spec: world, catalogue_variety: variety, mpp, px, diameter_m: diameter, scenes: [], errors: page.errors };
  for (const scene of scenes) {
    await P.look(page, { x: scene.at[0], y: scene.at[1], mpp });
    await P.shot(page, join(out, `${scene.name}.png`));
    await page.evaluate(() => window.__ew.map.warmTrees());
    await page.waitForFunction(() => window.__ew.map.st.gpu.ready('trees_query'), null, { timeout: 600000, polling: 500 });
    const result = await page.evaluate(async ({ at, diameter }) => {
      const e = window.__ew, cell = e.world.meta.cell_m;
      const shape = { x: at[0] * cell, y: at[1] * cell, turn: 0, lengthM: diameter, widthM: diameter };
      return { shape, trees: await e.map.treesIn(shape), memory: e.map.st.gpu.memory(), year: e.world.meta.frames[0].year };
    }, { at: scene.at, diameter });
    report.scenes.push({ name: scene.name, about: scene.about, at: scene.at, ...result, ...summarize(result.trees) });
    console.log(`${scene.name}: ${result.trees.length} plants`);
  }
  writeFileSync(join(out, 'asset-audit.json'), JSON.stringify(report, null, 2) + '\n');
  if (page.errors.length) throw new Error(`${page.errors.length} page errors: ${page.errors.join('; ')}`);
} finally { await browser.close(); server.close(); }
