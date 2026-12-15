// usage: node seasons.mjs OUTDIR SET SCENE:MPP,SCENE:MPP,...   steps 4 seasons at each view (clock held), pictures + timings
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
const pw = createRequire(import.meta.url)((process.env.PLAYWRIGHT ?? '/opt/node22/lib/node_modules/playwright'));
const probe = await pw.chromium.launch(); const pg0 = await probe.newPage(); const proto = Object.getPrototypeOf(pg0); const g0 = proto.goto; proto.goto = function (u, o) { return g0.call(this, u, { ...o, timeout: 600000 }); }; await probe.close();
const L = new URL('.', import.meta.url).pathname.replace(/\/$/, '');
const P = await import(L + '/page.mjs'), { kinds } = await import(L + '/read.mjs');
const [out, setName, views, siteName = 'site-season'] = process.argv.slice(2);
const SC = JSON.parse(readFileSync(L + '/scenes.json', 'utf8'));
const set = SC.sets[setName], world = SC.worlds[set.world];
const at = process.env.WORLD_FILE; // relative to out/look, e.g. worlds/owner223/snap_00020_05.bin.gz
mkdirSync(out, { recursive: true });
P.site(siteName);
const { server, url } = await P.serve(), browser = await P.launch();
const page = await P.open(browser, url, siteName, at, { px: 400, scale: 1, months: 1 });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const info = () => page.evaluate(() => { const e = window.__ew, st = e.map.st, v = st.versions;
  return { year: +e.world.meta.frames[0].year.toFixed(3), epoch: e.between.epoch, epochFor: st.epochFor, shown: v.shown && [v.shown.id, v.shown.epoch], pending: v.pending && [v.pending.id, v.pending.epoch], fading: v.fading() }; });
const res = [];
for (const spec of views.split(',')) {
  const [sn, mpp] = spec.split(':'), scene = set.scenes.find(s => s.name === sn), name = `${sn}_${mpp}`;
  console.log(name, await kinds(page, scene.at));
  await P.look(page, { x: scene.at[0], y: scene.at[1], mpp: +mpp });
  for (let k = 0; k <= 4; k++) {
    const t0 = Date.now();
    if (k > 0) {
      const m = await page.evaluate(() => window.__ew.seasonMonths()), y0 = (await info()).year;
      await page.evaluate(m => window.__ew.live.step(m), m);
      await page.waitForFunction(y => window.__ew.world.meta.frames[0].year >= y, y0 + m / 12 - 1e-3, { timeout: 600000, polling: 100 });
      await sleep(1000);
      await page.waitForFunction(() => { const e = window.__ew, st = e.map.st, v = st.versions; return v.shown && v.shown.epoch === e.between.epoch && !v.pending && st.epochFor === e.between.epoch; }, null, { timeout: 900000, polling: 500 });
    }
    const shownAfter = (Date.now() - t0) / 1000, i = await info();
    const f = join(out, `${name}_${k}_y${i.year}.png`);
    await P.shot(page, f);
    const r = { name, k, ...i, secondsToShow: shownAfter };
    res.push(r); console.log(JSON.stringify(r));
  }
}
writeFileSync(join(out, 'seasons.json'), JSON.stringify({ res, errors: page.errors }, null, 1));
await browser.close(); server.close();
