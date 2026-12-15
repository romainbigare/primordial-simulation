// node timing.mjs OUT : the first picture and the kinds change, and the pictures at the video's place, for the base and the new build; the ground job and the marks' decision timed on the new.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { P, at, ROOT } from './common.mjs';
const out = process.argv[2]; mkdirSync(out, { recursive: true });
const builds = { base: process.env.BASE_DIST, new: join(ROOT, 'web/dist') };
const [vx, vy] = [28.31, 13.45];
/** Told: what a page that is not whole waits for: the programs made, what `unsettled()` names, the plates refused by what, and the page's errors. */
const made = [];
async function say(page, tag, t0) {
  const d = await page.evaluate(() => { const e = window.__ew, gpu = e.map.st.gpu; return { ready: Object.fromEntries(['land', 'marks', 'reach', 'cover', 'ground'].map(n => [n, gpu.ready(n)])), unsettled: e.map.unsettled(), shown: !!e.map.st.versions.shown, made: e.programs() }; });
  made.push(...d.made); d.made = made.map(p => JSON.stringify(p).slice(0, 90)).slice(-14);
  console.log('SAY', tag, Math.round((Date.now() - t0) / 1000), JSON.stringify(d), JSON.stringify(page.errors.slice(0, 3)));
}
for (const tag of (process.env.BUILDS ?? 'base,new').split(',')) {
  process.env.LOOK_DIST = builds[tag];
  P.site('wp11t-' + tag, null);
  const { server, url } = await P.serve();
  const b = await P.launch();
  const t0 = Date.now();
  const page = await P.open(b, url, 'wp11t-' + tag, at, { px: 390, scale: 2, months: 0 });
  const tOpen = Date.now() - t0;
  await P.look(page, { x: vx, y: vy, mpp: 5 });
  let w1 = -1;
  for (let i = 0; i < 25 && w1 < 0; i++) { w1 = await P.settle(page, 60000); if (w1 < 0 && (i === 0 || i % 4 === 3)) await say(page, tag, t0); }
  const tFirst = Date.now() - t0;
  const r = { tag, openMs: tOpen, firstFullScreenMs: tFirst, settled: w1 >= 0, unsettled: w1 >= 0 ? null : await page.evaluate(() => window.__ew.map.unsettled()), errors: page.errors.slice(0, 5) };
  const t1 = Date.now();
  await P.step(page, 1);
  await P.look(page, { x: vx, y: vy, mpp: 5 });
  await P.settle(page, 1500000);
  r.kindsChangeMs = Date.now() - t1;
  for (const mpp of [10, 5, 2.5]) {
    await P.look(page, { x: vx, y: vy, mpp });
    try { const { png } = await P.shot(page); writeFileSync(`${out}/vid_${mpp}_${tag}.png`, png); } catch (e) { r['shot' + mpp] = String(e.message).slice(0, 120) + ' unsettled: ' + JSON.stringify(await page.evaluate(() => window.__ew.map.unsettled())); }
  }
  if (tag === 'new') {
    r.ground = await page.evaluate(() => {
      const st = window.__ew.map.st, gpu = st.gpu, layer = st.layer, ver = st.versions.shown;
      if (!ver) return { error: 'no version is shown' };
      const rec = layer.record(ver.cover, st.cellM, 50);
      const tiny = gpu.texture('t', 1, 1, 'rgba8unorm', 1, 1, true), res = { layers: rec.gen.field.layers, w: rec.gen.field.w, h: rec.gen.field.h };
      const run = () => { rec.gen.grounded.clear(); const todo = layer.groundTodo(rec, ver.land), d = layer.decidingOf(gpu, todo), texels = todo.reduce((n, t) => n + t.rect[2] * t.rect[3], 0); const t = performance.now(); layer.decideSome(gpu, d, Infinity); gpu.readNow(tiny); return { texels, ms: performance.now() - t, cells: d.cells }; };
      res.job = [run(), run(), run()];
      let cells = 0; const od = layer.decidingOf.bind(layer); layer.decidingOf = (g, t) => { const d = od(g, t); cells += d.cells; return d; };
      const e = window.__ew, c = e.world.meta.cell_m, shape = { x: 28.92 * c, y: 17.07 * c, turn: 0, lengthM: 300, widthM: 300 };
      const t = performance.now(); let n = e.map.treesIn(shape).length; const ms1 = performance.now() - t, c1 = cells;
      const t2 = performance.now(); n = e.map.treesIn(shape).length; const ms2 = performance.now() - t2;
      res.marks = { cells: c1, ms1, ms2, trees: n };
      layer.decidingOf = od;
      return res;
    });
  }
  console.log('TIMING', JSON.stringify(r));
  await b.close(); server.close();
}
console.log('timing: done');
