// usage: node find.mjs OUTDIR : whole island at Jul, Oct, Jan, Apr (clock held), to find where the trees change colour
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
const pw = createRequire(import.meta.url)((process.env.PLAYWRIGHT ?? '/opt/node22/lib/node_modules/playwright'));
const probe = await pw.chromium.launch(); const pg0 = await probe.newPage(); const proto = Object.getPrototypeOf(pg0); const g0 = proto.goto; proto.goto = function (u, o) { return g0.call(this, u, { ...o, timeout: 600000 }); }; await probe.close();
const L = new URL('.', import.meta.url).pathname.replace(/\/$/, '');
const P = await import(L + '/page.mjs');
const [out] = process.argv.slice(2);
const SC = JSON.parse(readFileSync(L + '/scenes.json', 'utf8'));
const set = SC.sets.owner, world = SC.worlds[set.world];
const at = process.env.WORLD_FILE; // relative to out/look, e.g. worlds/owner223/snap_00020_05.bin.gz
mkdirSync(out, { recursive: true });
P.site('site-season');
const { server, url } = await P.serve(), browser = await P.launch();
const page = await P.open(browser, url, 'site-season', at, { px: 400, scale: 1, months: 1 });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const meta = await page.evaluate(() => { const m = window.__ew.world.meta; return { w: m.w, h: m.h, cell_m: m.cell_m }; });
console.log(JSON.stringify(meta));
const mpp = meta.cell_m * meta.w / 380;
await P.look(page, { x: meta.w / 2, y: meta.h / 2, mpp });
for (let k = 0; k < 4; k++) {
  if (k > 0) {
    const m = await page.evaluate(() => window.__ew.seasonMonths()), y0 = await P.year(page);
    await page.evaluate(m => window.__ew.live.step(m), m);
    await page.waitForFunction(y => window.__ew.world.meta.frames[0].year >= y, y0 + m / 12 - 1e-3, { timeout: 600000, polling: 100 });
    await sleep(1000);
    await page.waitForFunction(() => { const e = window.__ew, st = e.map.st, v = st.versions; return v.shown && v.shown.epoch === e.between.epoch && !v.pending && st.epochFor === e.between.epoch; }, null, { timeout: 900000, polling: 500 });
  }
  const y = await P.year(page);
  await P.shot(page, join(out, `island_${k}_y${y.toFixed(2)}.png`));
  console.log(k, y);
}
console.log(JSON.stringify(page.errors));
await browser.close(); server.close();
