// `npm run look -- bench SCENE.json OUT [--phone yes] [--watch yes]`: the live layer's programs drawn over a still background with made-up data
// from a scene file (web/look/bench/*.json), in the page's own GPU wrapper, programs and sprites, with no world and no wasm (README.md "The bench").
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, existsSync, createReadStream, watch } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve, dirname, basename, extname } from 'node:path';
import { launch } from './page.mjs';
import { lab, sheet } from './lab.mjs';
import { encode } from './encode.mjs';
import { build, OUT, TEXTURES, PAGE_INPUTS } from './bench-build.mjs';

/** A phone's map: css px a side and the screen's pixels a css px (as `look --px 390 --scale 2`). */
const PHONE = { px: 390, scale: 2 };
/** The contact sheet of a film holds at most this many of its pictures, evenly spread, in this many columns. */
const SHEET_FRAMES = 12, SHEET_COLS = 6;
/** A change of a file is acted on once it has been still this long, ms. */
const SETTLE_MS = 300;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json' };

const secs = ms => `${(ms / 1000).toFixed(1)} s`;

/** The server of the bench: its page from `OUT`, its textures (the animals' sprites) from `web/textures`. */
function serve() {
  return new Promise(ok => {
    const server = createServer((req, res) => {
      const name = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/$/, '/index.html');
      const file = [join(OUT, name), join(TEXTURES, name)].find(f => (f.startsWith(OUT) || f.startsWith(TEXTURES)) && existsSync(f) && statSync(f).isFile());
      if (!file) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
      createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => ok({ server, url: `http://127.0.0.1:${server.address().port}` }));
  });
}

/** The scene files `what` names: a file, or a folder of them. */
function sceneFiles(what) {
  return statSync(what).isDirectory() ? readdirSync(what).filter(f => f.endsWith('.json') && f !== 'tsconfig.json').sort().map(f => join(what, f)) : [what];
}

/** The browser's page of the bench at `url`, with the page's errors kept in `page.errors`. */
async function openPage(browser, url, phone) {
  const size = phone ? PHONE : { px: 400, scale: 1 };
  const page = await (await browser.newContext({ viewport: { width: size.px + 20, height: size.px + 20 }, hasTouch: phone })).newPage();
  page.errors = [];
  page.on('console', m => { if (m.type() === 'error' && !/GPU stall|adapter/i.test(m.text())) page.errors.push(m.text()); });
  page.on('pageerror', e => page.errors.push(`pageerror: ${e.message}`));
  await page.goto(`${url}/index.html`);
  await page.waitForFunction(() => window.bench, null, { timeout: 60000 });
  return page;
}

/** Draw `scene` (the file `file`): its pictures at each real time, written to `out`; the times each took. */
async function drawScene(page, file, out, phone, say, clock, mpp = null, costs = false) {
  const scene = JSON.parse(readFileSync(file, 'utf8')), t0 = Date.now();
  if (phone) scene.camera = { ...scene.camera, ...PHONE };
  if (mpp !== null) { scene.camera = { ...scene.camera, mpp }; scene.name = `${scene.name}_${mpp}`; }
  if (scene.follow && typeof scene.follow === 'object') scene.follow = scene.follow[String(scene.camera.mpp)];
  const png = scene.background?.png ? [...readFileSync(resolve(dirname(file), scene.background.png))] : null;
  const loaded = await page.evaluate(([s, p]) => window.bench.load(s, p), [scene, png]);
  const times = scene.film ? Array.from({ length: Math.round(scene.film.seconds * scene.film.fps) }, (_, k) => +(k / scene.film.fps).toFixed(4)) : scene.times ?? [0];
  const files = [], each = [];
  for (const t of times) {
    const f0 = Date.now(), url = await page.evaluate(t => window.bench.frame(t), t);
    each.push(Date.now() - f0);
    for (const note of await page.evaluate(() => window.bench.notes())) say(`  ${note}`);
    const f = join(out, `${scene.name}_t${t}.png`);
    writeFileSync(f, Buffer.from(url.split(',')[1], 'base64'));
    if (costs) {
      say(`  t=${t} s of ${scene.name}: program, GLSL chars, draws, quad px, changed px, ms`);
      for (const c of await page.evaluate(t => window.bench.cost(t), t)) say(`    ${c.program}  ${c.glsl}  ${c.draws}  ${c.quadPx}  ${c.changedPx}  ${c.ms.toFixed(0)}`);
    }
    clock.first ??= Date.now();
    files.push({ file: f, t });
  }
  say(`${scene.name}: load ${secs(loaded.ms)}, ${times.length} pictures, first ${each[0]} ms, then ${each.length > 1 ? `${Math.round(each.slice(1).reduce((a, b) => a + b, 0) / (each.length - 1))} ms each` : '-'}; ${secs(Date.now() - t0)}`);
  return { scene, files, each, loadMs: loaded.ms };
}

/** The sheet of one scene's pictures and, for a film, its animation. */
async function present(labPage, drawn, out, say) {
  const { scene, files } = drawn, step = Math.max(1, Math.ceil(files.length / SHEET_FRAMES)), shown = files.filter((_, k) => k % step === 0);
  const items = shown.map(f => ({ label: `${scene.name} ${scene.camera.mpp} m/px t=${f.t} s`, png: readFileSync(f.file) }));
  const sheetFile = join(out, `${scene.name}_sheet.png`);
  writeFileSync(sheetFile, await sheet(labPage, items, Math.min(SHEET_COLS, items.length)));
  say(`  ${sheetFile}`);
  if (scene.film) {
    const t0 = Date.now();
    try { encode(files.map(f => ({ file: f.file, dt: 1 / scene.film.fps })), join(out, scene.name)); say(`  ${join(out, scene.name)}.gif, .webp (made in ${secs(Date.now() - t0)})`); }
    catch (e) { say(`  no film (ffmpeg: ${e.message.split('\n')[0]}): the sheet stands in`); }
  }
}

/** `bench SCENE OUT [--phone yes] [--watch yes] [--cost yes]`. */
export async function bench(scenes, out, flags, say = console.log) {
  const t0 = Date.now(), phone = flags.phone === 'yes', list = sceneFiles(scenes), clock = { first: null };
  mkdirSync(out, { recursive: true });
  let made = await build();
  say(`build: ${made.ms} ms${made.shaders ? ' (programs made)' : ''}${made.page ? ' (page made)' : ''}`);
  const { server, url } = await serve(), browser = await launch(), labPage = await lab(browser);
  let page = await openPage(browser, url, phone);
  const run = async files => {
    const drawn = [];
    for (const f of files) {
      // (A scene's camera may name several views, `mpp: [0.1, 0.02]`: one set of pictures each.)
      const views = [JSON.parse(readFileSync(f, 'utf8')).camera.mpp].flat();
      for (const mpp of views) {
        try { drawn.push(await drawScene(page, f, out, phone, say, clock, views.length > 1 ? mpp : null, flags.cost === 'yes')); await present(labPage, drawn.at(-1), out, say); }
        catch (e) { say(`${basename(f)} ${mpp}: ${e.message.split('\n')[0]}`); }
      }
    }
    if (page.errors.length) say(`page errors: ${[...new Set(page.errors)].slice(0, 5).join(' | ')}`);
    return drawn;
  };
  const first = await run(list);
  say(`first picture ${secs(clock.first - t0)} after the command began; ${first.length} scenes drawn in ${secs(Date.now() - t0)}`);
  if (flags.watch !== 'yes') { await browser.close(); server.close(); return; }
  say('watching: a change of a scene file draws it again; a change of the page'+"'s sources or shaders builds the bench again and opens its page anew (Ctrl-C ends)");
  // (One change is acted on at a time: those that come meanwhile wait, and are acted on together once it is done.)
  let timer = 0, scenesDue = new Set(), pageDue = false, working = Promise.resolve();
  const act = async () => {
    const files = [...scenesDue], rebuild = pageDue;
    scenesDue = new Set(); pageDue = false;
    try {
      if (rebuild) {
        made = await build();
        say(`build: ${made.ms} ms${made.shaders ? ' (programs made)' : ''}`);
        await page.context().close();
        page = await openPage(browser, url, phone);
      }
      await run(rebuild ? list : files);
    } catch (e) { say(`failed: ${e.message.split('\n')[0]}`); }
  };
  const due = () => { clearTimeout(timer); timer = setTimeout(() => { working = working.then(act); }, SETTLE_MS); };
  for (const f of list) watch(f, () => { scenesDue.add(f); due(); });
  for (const dir of [...PAGE_INPUTS, join(dirname(PAGE_INPUTS[0]), 'shaders')]) if (existsSync(dir)) watch(dir, { recursive: true }, () => { pageDue = true; due(); });
  await new Promise(() => {});
}
