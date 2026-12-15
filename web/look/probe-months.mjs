// usage: WORLD_FILE=worlds/... node probe-months.mjs OUTDIR SCENE:MPP,... : the owner scenes, one picture each month for 12 months (clock held), the numbers of the tree-green pixels each month. Works on any build (no version hooks).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? '/opt/node22/lib/node_modules/playwright');
const probe = await pw.chromium.launch(); const pg0 = await probe.newPage(); const proto = Object.getPrototypeOf(pg0); const g0 = proto.goto; proto.goto = function (u, o) { return g0.call(this, u, { ...o, timeout: 600000 }); }; await probe.close();
const L = new URL('.', import.meta.url).pathname.replace(/\/$/, '');
const P = await import(L + '/page.mjs');
const [out, views, siteName = 'site-months'] = process.argv.slice(2);
const SC = JSON.parse(readFileSync(L + '/scenes.json', 'utf8')), set = SC.sets.owner;
mkdirSync(out, { recursive: true });
P.site(siteName);
const { server, url } = await P.serve(), browser = await P.launch();
const page = await P.open(browser, url, siteName, process.env.WORLD_FILE, { px: 400, scale: 1, months: 1 });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = [];
for (const spec of views.split(',')) {
  const [sn, mpp] = spec.split(':'), scene = set.scenes.find(s => s.name === sn), name = `${sn}_${mpp}`;
  await P.look(page, { x: scene.at[0], y: scene.at[1], mpp: +mpp });
  for (let k = 0; k <= 12; k++) {
    if (k > 0) {
      const y0 = await P.year(page);
      await page.evaluate(() => window.__ew.live.step(1));
      await page.waitForFunction(y => window.__ew.world.meta.frames[0].year >= y, y0 + 1 / 12 - 1e-3, { timeout: 600000, polling: 100 });
      await sleep(3000);
    }
    const y = await P.year(page);
    await P.shot(page, join(out, `${name}_${String(k).padStart(2, '0')}_y${y.toFixed(3)}.png`));
    res.push({ name, k, year: y }); console.log(name, k, y);
  }
}
writeFileSync(join(out, 'months.json'), JSON.stringify({ res, errors: page.errors }));
await browser.close(); server.close();
