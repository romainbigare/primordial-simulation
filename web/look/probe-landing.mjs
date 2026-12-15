// usage: node probe-landing.mjs OUTDIR SCENE:MPP[,..] --phone yes : a phone's map (390 x 844 css px, 2 px each, coarse pointer), one real season stepped, the pending version watched
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
const pw = createRequire(import.meta.url)((process.env.PLAYWRIGHT ?? '/opt/node22/lib/node_modules/playwright'));
const probe = await pw.chromium.launch(); const pg0 = await probe.newPage(); const proto = Object.getPrototypeOf(pg0); const g0 = proto.goto; proto.goto = function (u, o) { return g0.call(this, u, { ...o, timeout: 600000 }); }; await probe.close();
const L = new URL('.', import.meta.url).pathname.replace(/\/$/, '');
const P = await import(L + '/page.mjs');
const [out, views] = process.argv.slice(2);
const SC = JSON.parse(readFileSync(L + '/scenes.json', 'utf8'));
const set = SC.sets.owner, world = SC.worlds[set.world];
const at = process.env.WORLD_FILE; // relative to out/look, e.g. worlds/owner223/snap_00020_05.bin.gz
mkdirSync(out, { recursive: true });
P.site('site-season');
const { server, url } = await P.serve(), browser = await P.launch();
const page = await P.open(browser, url, 'site-season', at, { px: 390, scale: 2, months: 1 });
await page.setViewportSize({ width: 800, height: 1100 });
await page.evaluate(() => { document.getElementById('map').style.height = '844px'; window.dispatchEvent(new Event('resize')); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const state = () => page.evaluate(() => { const e = window.__ew, st = e.map.st, v = st.versions, plan = st.plan, store = st.store;
  let aside = 0; for (let i = 0; i < store.size; i++) if (store.slot(i)?.aside) aside++;
  const q = plan ? plan.queue : [];
  const fl = st.sharp.field, hist = a => { const o = {}; for (const v of a) o[v] = (o[v] ?? 0) + 1; return o; }, lat = fl && fl.lattice.levels, f = fl && { n: fl.n, res: hist(fl.cells.map(c => c.resident.at.depth)), top: hist(fl.cells.map(c => c.top)), high: hist(fl.cells.map(c => c.high)), zoom: hist(fl.cells.map(c => +c.zoom.toFixed(2))), lat: [+Math.min(...lat).toFixed(2), +Math.max(...lat).toFixed(2)], held: hist([...Array(store.size).keys()].map(i => store.slot(i)).filter(s => s && s.whole).map(s => s.at.depth)) };
  return { f, t: +(performance.now() / 1000).toFixed(0), year: +e.world.meta.frames[0].year.toFixed(3), epoch: e.between.epoch, shown: v.shown && v.shown.id, pending: v.pending && v.pending.id, fading: v.fading(),
    slots: store.size, held: store.counts().held, aside, spared: st.spared.size, mirror: plan ? plan.mirror.size : 0, layers: st.arrays.colour.layers, fine: st.sharp.field ? st.sharp.field.n : 0, stolen: st.arrays.stolen(), queue: q.length, qHeld: q.filter(w => w.held).length, qReady: q.filter(w => !w.held && w.ready).length, qNotReady: q.filter(w => !w.held && !w.ready).length, evicted: store.counts().evicted, drawing: !!st.drawing, job: !!st.job, field: st.sharp.field ? st.sharp.field.cells.length : 0, w: st.cv.clientWidth, h: st.cv.clientHeight, dpr: st.drawnDpr() }; });
for (const spec of views.split(',')) {
  const [sn, mpp] = spec.split(':'), scene = set.scenes.find(s => s.name === sn), name = `${sn}_${mpp}`;
  await P.look(page, { x: scene.at[0], y: scene.at[1], mpp: +mpp });
  await P.shot(page, join(out, `${name}_0.png`));
  console.log(name, 'start', JSON.stringify(await state()));
  const m = await page.evaluate(() => window.__ew.seasonMonths()), y0 = await P.year(page);
  await page.evaluate(m => window.__ew.live.step(m), m);
  await page.waitForFunction(y => window.__ew.world.meta.frames[0].year >= y, y0 + m / 12 - 1e-3, { timeout: 600000, polling: 100 });
  const t0 = Date.now(); let done = false;
  while ((Date.now() - t0) / 1000 < 420) {
    const s = await state(); console.log(name, ((Date.now() - t0) / 1000).toFixed(0) + 's', JSON.stringify(s));
    if (s.shown !== null && s.pending === null && s.epoch === (await page.evaluate(() => window.__ew.map.st.versions.shown.epoch))) { done = true; break; }
    await sleep(done ? 0 : 2000);
  }
  console.log(name, done ? 'SHOWN after ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s' : 'NOT SHOWN in 420 s');
  await P.shot(page, join(out, `${name}_1.png`), { drawn: true });
  console.log(name, 'landed', JSON.stringify(await state()));
  await sleep(30000);
  await P.shot(page, join(out, `${name}_2.png`), { drawn: true });
  console.log(name, 'landed+30s', JSON.stringify(await state()));
}
console.log(JSON.stringify(page.errors));
await browser.close(); server.close();
