// Long-lived driver for the round-3 gamer test: one warm browser, the real page with its real controls visible.
// Snippets are POSTed to http://127.0.0.1:8899 (see run.sh); they see {H, page}.
import { createServer } from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
const R = '/home/user/primordial-simulation/web/look/';
const P = await import(R + 'page.mjs');
const { server, url: base } = await P.serve();
P.site('site');
const browser = await P.launch();
const state = { page: null, shots: process.env.SHOTS || './shots', n: 0 };
const H = { P, base, browser, state };
const sleep = ms => new Promise(r => setTimeout(r, ms));
H.sleep = sleep;
H.open = async (w, { width = 1000, height = 700, scale = 1 } = {}) => {
  if (state.page) await state.page.close();
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  page.errors = [];
  page.on('console', m => { if (m.type() === 'error' && !/GPU stall|adapter/i.test(m.text())) page.errors.push(m.text()); });
  page.on('pageerror', e => page.errors.push('pageerror: ' + e.message));
  await page.goto(`${base}/site/index.html?world=${base}/worlds/r3/${w}.bin.gz`);
  await P.opened(page);
  state.page = page; state.world = w;
  return 'opened ' + w;
};
// place the camera exactly (a script, like a wheel zoom would end); keeps the real flow
H.cam = async (x, y, mpp) => {
  await state.page.evaluate(({ x, y, mpp }) => { const e = window.__ew, m = e.map, cv = document.getElementById('cv'), s = e.world.meta.cell_m / mpp;
    m.cam = { s, ox: cv.clientWidth / 2 - x * s, oy: cv.clientHeight / 2 - y * s }; m.fitted = false; m.invalidate(); }, { x, y, mpp });
  await sleep(300);
};
H.where = () => state.page.evaluate(() => { const e = window.__ew, m = e.map, cv = document.getElementById('cv'); const s = m.cam.s;
  return { x: (cv.clientWidth / 2 - m.cam.ox) / s, y: (cv.clientHeight / 2 - m.cam.oy) / s, mpp: e.world.meta.cell_m / s }; });
H.snap = async (name, { wait = true, full = true } = {}) => {
  const t = Date.now(); let w = 0;
  if (wait) w = await P.settle(state.page, 240000);
  const f = `${state.shots}/${name}.png`; mkdirSync(state.shots, { recursive: true });
  await state.page.screenshot({ path: f });
  return { f, waited: w, ms: Date.now() - t };
};
H.cur = (x, y) => state.page.mouse.move(x, y);
H.wheel = async (x, y, notches, dir = -1) => { await state.page.mouse.move(x, y); for (let i = 0; i < Math.abs(notches); i++) { await state.page.mouse.wheel(0, dir * 300); await sleep(120); } };
H.errors = () => state.page.errors;
createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  try { const f = new (Object.getPrototypeOf(async function () {}).constructor)('H', 'page', body); const r = await f(H, state.page); res.end(JSON.stringify(r ?? null)); }
  catch (e) { res.statusCode = 500; res.end(String(e.stack || e)); }
}).listen(+(process.env.PORT||8899), '127.0.0.1', () => console.log('ready'));
