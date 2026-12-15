// usage: WORLD_FILE=worlds/... node probe-shedreal.mjs OUTDIR [SITE] : for 13 months (one a month, from the world's file), print how much the world's tree cover sheds with the
// ground's real temperature and the real cooling (style.ts kindLook): the share of tree cover that has lost its leaves (1 - `left`), world wide and at three squares, with their kinds' frost genes. No pictures.
import { mkdirSync } from 'node:fs';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? '/opt/node22/lib/node_modules/playwright');
const probe = await pw.chromium.launch(); const pg0 = await probe.newPage(); const proto = Object.getPrototypeOf(pg0); const g0 = proto.goto; proto.goto = function (u, o) { return g0.call(this, u, { ...o, timeout: 600000 }); }; await probe.close();
const L = new URL('.', import.meta.url).pathname.replace(/\/$/, '');
const P = await import(L + '/page.mjs');
const [out, siteName = 'site-shedreal'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const dir = P.site(siteName);
const HOOK = `
window.__ew.shedReal = picks => {
  const e = window.__ew, m = e.world.meta, t = m.tiles, c = e.live.cells, rows = c.rows, falling = cooling(m.frames[0].year, (m.lat_north + m.lat_south) / 2);
  const world = { treeCover: 0, shed: 0, shedSq: 0, coldSq: 0, tMin: 1e9, tMax: -1e9 }, at = picks.map(p => ({ ...p, kinds: [] }));
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
    const i = y * m.w + x, base = c.of[i] * c.len;
    if (rows[base + TABLE_ROW.land] < 0.5) continue;
    const tg = rows[base + TABLE_ROW.t], pick = at.find(p => p.x === x && p.y === y);
    let cover = 0, shed = 0;
    for (let k = 0; k < c.kinds; k++) {
      const o = base + c.kindsAt + k * t.kind_row;
      if (rows[o + K.root] < 0 || rows[o + K.kg] <= 0) continue;
      const r = rows.subarray(o, o + t.kind_row), design = designOf(r[K.height], r[K.walls]);
      if (design !== DESIGN.tree) continue;
      const look = lookOfRow(r, design, t.walls, tg, 273.15, falling), s = 1 - look.left;
      cover += r[K.cover]; shed += r[K.cover] * s;
      if (pick) pick.kinds.push({ cover: +r[K.cover].toFixed(3), frost: +r[K.frost].toFixed(1), leaf: +r[K.leaf].toFixed(2), act: +r[K.act].toFixed(2), left: +look.left.toFixed(3) });
    }
    if (cover > 0.02) { world.treeCover += cover; world.shed += shed; if (shed / cover > 0.1) world.shedSq++; if (tg < 273.15) world.coldSq++; world.tMin = Math.min(world.tMin, tg); world.tMax = Math.max(world.tMax, tg); }
    if (pick) pick.t = +tg.toFixed(1);
  }
  return { year: +m.frames[0].year.toFixed(3), falling: +falling.toFixed(2), world, at };
};`;
const f = join(dir, 'index.html'); let html = readFileSync(f, 'utf8'); const at = html.lastIndexOf(P.SCRIPT_END);
writeFileSync(f, html.slice(0, at) + HOOK + html.slice(at));
const { server, url } = await P.serve(), browser = await P.launch();
const page = await P.open(browser, url, siteName, process.env.WORLD_FILE, { px: 400, scale: 1, months: 1 });
const picks = [{ x: 23, y: 9 }, { x: 26, y: 12 }, { x: 24, y: 16 }];
for (let k = 0; k <= 12; k++) {
  if (k > 0) {
    const y0 = await P.year(page);
    await page.evaluate(() => window.__ew.live.step(1));
    await page.waitForFunction(y => window.__ew.world.meta.frames[0].year >= y, y0 + 1 / 12 - 1e-3, { timeout: 600000, polling: 100 });
  }
  console.log('MONTH', k, JSON.stringify(await page.evaluate(p => window.__ew.shedReal(p), picks)));
}
console.log('ERRORS', JSON.stringify(page.errors));
await browser.close(); server.close();
