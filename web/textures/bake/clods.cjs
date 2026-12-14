// Renders the clods' sprites (clods.html, clods_render.js) to OUT/clod_<variant>_<tumble>.png and OUT/clods.json (the lowest point of each, in radii): `node clods.cjs OUT [variants] [tumbles]`,
// e.g. `node clods.cjs out 0,1,2 0,90`. Serve the folder that holds clods.html, clods_render.js, `clods/grass.jpg`, `clods/soil.jpg` (web/textures/SOURCES.md) and `three_nm` (the three.js
// package's node_modules) at http://localhost:8842, then pack the result with `python3 -I clods.py OUT`.
const { chromium } = require('playwright'); const fs = require('fs');
(async () => {
  const out = process.argv[2], pick = s => (s ? s.split(',').map(Number) : null);
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 400, height: 300 } });
  p.on('console', m => { if (!/GPU stall|Driver Message/.test(m.text())) console.log('C', m.text()); }); p.on('pageerror', e => console.log('E', e.message));
  await p.goto('http://localhost:8842/clods.html');
  await p.waitForFunction(() => window.ready === true, null, { timeout: 120000 });
  const n = await p.evaluate(() => window.clodCount), variants = pick(process.argv[3]) || [...Array(n).keys()], tumbles = pick(process.argv[4]) || [0, 45, 90, 135, 180, 225, 270, 315];
  const table = fs.existsSync(`${out}/clods.json`) ? JSON.parse(fs.readFileSync(`${out}/clods.json`)) : {};
  for (const v of variants) for (const t of tumbles) {
    const r = await p.evaluate(a => window.clodSprite({ variant: a[0], tumble: a[1] }), [v, t]);
    fs.writeFileSync(`${out}/clod_${v}_${t}.png`, Buffer.from(r.url.split(',')[1], 'base64')); table[`${v}_${t}`] = r.foot;
  }
  fs.writeFileSync(`${out}/clods.json`, JSON.stringify(table));
  await b.close();
})();
