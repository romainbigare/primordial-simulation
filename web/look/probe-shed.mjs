// usage: WORLD_FILE=worlds/... node probe-shed.mjs OUTDIR [SITE] : search the world's cells table for places with the most deciduous tree cover (a kind of design tree whose leaves fall in deep cold: style.ts kindLook `left`),
// print the ranking, then take 12 months of pictures (one a month, clock held) at 0.3 m a pixel at the top 3 places apart from each other. Works on any build.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? '/opt/node22/lib/node_modules/playwright');
const probe = await pw.chromium.launch(); const pg0 = await probe.newPage(); const proto = Object.getPrototypeOf(pg0); const g0 = proto.goto; proto.goto = function (u, o) { return g0.call(this, u, { ...o, timeout: 600000 }); }; await probe.close();
const L = new URL('.', import.meta.url).pathname.replace(/\/$/, '');
const P = await import(L + '/page.mjs');
const [out, siteName = 'site-shed'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const dir = P.site(siteName);
// The scan runs inside the page's scope (the names of the page's modules), put after the hooks.
const SCAN = `
window.__ew.shedScan = () => {
  const e = window.__ew, m = e.world.meta, t = m.tiles, c = e.live.cells, rows = c.rows, squares = [];
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
    const i = y * m.w + x, base = c.of[i] * c.len;
    if (rows[base + TABLE_ROW.land] < 0.5) continue;
    let decid = 0, ever = 0;
    for (let k = 0; k < c.kinds; k++) {
      const o = base + c.kindsAt + k * t.kind_row;
      if (rows[o + K.root] < 0 || rows[o + K.kg] <= 0) continue;
      const r = rows.subarray(o, o + t.kind_row), design = designOf(r[K.height], r[K.walls]);
      if (design !== DESIGN.tree) continue;
      const look = lookOfRow(r, design, t.walls, r[K.frost] - 30, 273.15, 1), shed = 1 - look.left;
      decid += r[K.cover] * shed; ever += r[K.cover] * (1 - shed);
    }
    if (decid + ever > 0.02) squares.push({ x, y, decid, ever });
  }
  return squares;
};`;
const f = join(dir, 'index.html'); let html = readFileSync(f, 'utf8'); const at = html.lastIndexOf(P.SCRIPT_END);
writeFileSync(f, html.slice(0, at) + SCAN + html.slice(at));
const { server, url } = await P.serve(), browser = await P.launch();
const page = await P.open(browser, url, siteName, process.env.WORLD_FILE, { px: 400, scale: 1, months: 1 });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const all = await page.evaluate(() => window.__ew.shedScan());
const stat = { treeSquares: all.length, decid_gt_0_1: all.filter(s => s.decid > 0.1).length, decid_gt_0_3: all.filter(s => s.decid > 0.3).length, ever_gt_0_1: all.filter(s => s.ever > 0.1).length, decidSum: +all.reduce((n, s) => n + s.decid, 0).toFixed(1), everSum: +all.reduce((n, s) => n + s.ever, 0).toFixed(1) };
console.log('STAT', JSON.stringify(stat));
const ranked = [...all].sort((a, b) => b.decid - a.decid);
console.log('TOP20', JSON.stringify(ranked.slice(0, 20).map(s => [s.x, s.y, +s.decid.toFixed(2), +s.ever.toFixed(2)])));
writeFileSync(join(out, 'ranking.json'), JSON.stringify({ stat, ranked: ranked.slice(0, 200) }));
const picks = []; for (const s of ranked) { if (s.decid < 0.05) break; if (picks.every(p => Math.hypot(p.x - s.x, p.y - s.y) >= 3)) picks.push(s); if (picks.length === 3) break; }
console.log('PICKS', JSON.stringify(picks));
for (const [n, s] of picks.entries()) {
  const name = `top${n + 1}_${s.x}_${s.y}`;
  await P.look(page, { x: s.x + 0.5, y: s.y + 0.5, mpp: 0.3 });
  for (let k = 0; k <= 12; k++) {
    if (k > 0) {
      const y0 = await P.year(page);
      await page.evaluate(() => window.__ew.live.step(1));
      await page.waitForFunction(y => window.__ew.world.meta.frames[0].year >= y, y0 + 1 / 12 - 1e-3, { timeout: 600000, polling: 100 });
      await sleep(3000);
    }
    const y = await P.year(page);
    await P.shot(page, join(out, `${name}_${String(k).padStart(2, '0')}_y${y.toFixed(3)}.png`));
    console.log(name, k, y);
  }
}
console.log('ERRORS', JSON.stringify(page.errors));
await browser.close(); server.close();
