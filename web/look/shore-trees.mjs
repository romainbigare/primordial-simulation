// Query real standing plants near a saved world's shore, using the page's own GPU decision.
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import * as P from './page.mjs';

const [snapshot, xText, yText, output] = process.argv.slice(2);
if (!snapshot || !output || !Number.isFinite(+xText) || !Number.isFinite(+yText)) throw new Error('usage: node look/shore-trees.mjs SNAPSHOT X_CELL Y_CELL OUT');
const at = [+xText, +yText], out = resolve(output), name = basename(snapshot);
mkdirSync(out, { recursive: true });
mkdirSync(join(P.OUT, 'given'), { recursive: true });
copyFileSync(resolve(snapshot), join(P.OUT, 'given', name));
const site = 'site-shore-trees';
P.site(site);
const { server, url } = await P.serve(), browser = await P.launch();
try {
  const page = await P.open(browser, url, site, `given/${name}`, { px: 400, months: 0 });
  await P.look(page, { x: at[0], y: at[1], mpp: 0.25 });
  await P.shot(page, join(out, 'shore.png'));
  await page.evaluate(() => window.__ew.map.warmTrees());
  await page.waitForFunction(() => window.__ew.map.st.gpu.ready('trees_query'), null, { timeout: 600000, polling: 500 });
  const result = await page.evaluate(async at => {
    const e = window.__ew, cell = e.world.meta.cell_m, trees = new Map();
    const offsets = [-20, 0, 20], diameter = 40;
    for (const dx of offsets) for (const dy of offsets) {
      const shape = { x: at[0] * cell + dx, y: at[1] * cell + dy, turn: 0, lengthM: diameter, widthM: diameter };
      for (const t of await e.map.treesIn(shape)) trees.set(`${t.x},${t.y}`, t);
    }
    return { cell_m: cell, year: e.world.meta.frames[0].year, trees: [...trees.values()] };
  }, at);
  result.trees.sort((a, b) => b.heightM - a.heightM);
  writeFileSync(join(out, 'trees.json'), JSON.stringify({ snapshot: resolve(snapshot), at, ...result, errors: page.errors }, null, 2) + '\n');
  console.log(`${result.trees.length} standing plants; ${page.errors.length} page errors; ${join(out, 'trees.json')}`);
  if (page.errors.length) process.exitCode = 1;
} finally { await browser.close(); server.close(); }
