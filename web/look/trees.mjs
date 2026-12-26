// The trees a tool can take up (web/src/trees-query.ts): shapes laid over a forest of the page's world, the plants the page says stand in each, drawn as dots at their feet over the
// map's own picture, beside the picture with none, so the dots can be judged against the crowns: one dot for each crown of the shape, none outside it.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as P from './page.mjs';
import { sheet } from './lab.mjs';

/** The most a shape is, m: how long a leg of a finger's way may be and how wide it is (web/src/sweep.ts), and the shapes tried as shares of the view's width: length, width, the turn (radians) and
 * where its middle lies from the view's, in views. */
const MOST_M = [60, 10];
const SHAPES = [
  { length: 0.7, width: 0.22, turn: 0, at: [0, 0] },
  { length: 0.7, width: 0.22, turn: 0.6, at: [0.05, 0.1] },
  { length: 0.45, width: 0.45, turn: 2.2, at: [-0.1, -0.12] },
];
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Wait until the card has made the program the question needs. */
async function warm(page) {
  await page.evaluate(() => window.__ew.map.warmTrees());
  await page.waitForFunction(() => window.__ew.map.st.gpu.ready('trees_query'), null, { timeout: 600000, polling: 500 });
}

/** In the page, ask for the trees in `shape` (m), put an outline of the shape and a dot at the foot of each tree over the map; the trees found and the ms it took. */
function ask(page, shape) {
  return page.evaluate(async shape => {
    const e = window.__ew, st = e.map.st, k = st.cam.s / e.world.meta.cell_m, t0 = performance.now();
    const trees = await e.map.treesIn(shape), ms = performance.now() - t0;
    const map = document.getElementById('map');
    if (getComputedStyle(map).position === 'static') map.style.position = 'relative';
    const lay = Object.assign(document.createElement('div'), { id: 'trees-overlay' });
    lay.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;overflow:hidden';
    const [[ax, ay], [bx, by]] = shape.path, h = shape.widthM * k, w = Math.hypot(bx - ax, by - ay) * k + h, cx = st.cam.ox + ((ax + bx) / 2) * k, cy = st.cam.oy + ((ay + by) / 2) * k;
    const outline = document.createElement('div');
    outline.style.cssText = `position:absolute;left:${cx - w / 2}px;top:${cy - h / 2}px;width:${w}px;height:${h}px;box-sizing:border-box;border:1px solid #0ff;border-radius:${h / 2}px;transform:rotate(${Math.atan2(by - ay, bx - ax)}rad)`;
    lay.append(outline);
    for (const t of trees) {
      const d = document.createElement('div');
      d.style.cssText = `position:absolute;left:${st.cam.ox + t.x * k - 3}px;top:${st.cam.oy + t.y * k - 3}px;width:6px;height:6px;border-radius:3px;background:#f0f;border:1px solid #fff;box-sizing:border-box`;
      lay.append(d);
    }
    map.append(lay);
    return { trees, ms };
  }, shape);
}

/** `trees OUT`: for each scene and view, the map's picture plain and with each shape's outline and dots, one sheet, and `OUT/trees.json` (the trees found, ms a question). */
export async function trees(out, { world, scenes, flags, px, s, at, say, reusePage = null }) {
  mkdirSync(out, { recursive: true });
  const views = (flags.views ?? '0.3,0.1').split(',').map(Number), page = reusePage ?? await P.open(s.browser, s.url, 'site', at, { px, months: world.step ?? 1 }), items = [], report = [];
  for (const scene of scenes) {
    for (const mpp of views) {
      await P.look(page, { x: scene.at[0], y: scene.at[1], mpp });
      await P.shot(page);
      await warm(page);
      const cell = await page.evaluate(() => window.__ew.world.meta.cell_m), view = px * mpp, name = `${scene.name}_${mpp}`;
      items.push({ label: `${name} plain`, png: (await P.shot(page, join(out, `${name}.png`))).png });
      for (const [i, sh] of SHAPES.entries()) {
        const lengthM = Math.min(sh.length * view, MOST_M[0]), widthM = Math.min(sh.width * view, MOST_M[1]);
        const x = scene.at[0] * cell + sh.at[0] * view, y = scene.at[1] * cell + sh.at[1] * view, half = Math.max(lengthM - widthM, 0) / 2;
        const shape = { path: [-half, half].map(d => [x + d * Math.cos(sh.turn), y + d * Math.sin(sh.turn)]), widthM };
        const { trees: found, ms } = await ask(page, shape), file = join(out, `${name}_shape${i}.png`);
        const { png } = await P.shot(page, file, { drawn: true });
        await page.evaluate(() => document.getElementById('trees-overlay').remove());
        items.push({ label: `${name} shape ${i}: ${found.length} trees, ${ms.toFixed(0)} ms`, png });
        report.push({ scene: scene.name, mpp, shape, count: found.length, ms, trees: found });
        say(`${name} shape ${i}: ${found.length} trees in ${ms.toFixed(0)} ms`);
      }
    }
  }
  writeFileSync(join(out, 'trees.json'), JSON.stringify(report, null, 1));
  writeFileSync(join(out, 'sheet.png'), await sheet(s.lab, items, 1 + SHAPES.length));
  say(`${join(out, 'sheet.png')}: ${page.errors.length} page errors${page.errors.length ? '\n' + page.errors.join('\n') : ''}`);
}
