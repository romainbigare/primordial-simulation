// The page under test: the built page (web/dist) copied with the tool's hooks, served with the saved worlds, and driven
// in a headless browser (Playwright's Chromium; with no graphics card it draws WebGL2 in software, with llvmpipe: `launch`).
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync, createReadStream } from 'node:fs';
import { join, extname, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHECK, frameCheck } from './frame-check.mjs';

/** The repository's root, and the tool's folder for what it makes (`out/look`, not in git). */
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const OUT = join(ROOT, 'out/look');

/** Playwright, found the normal way, else at `$PLAYWRIGHT` (a folder that holds its package). */
function playwright() {
  const require = createRequire(import.meta.url);
  try { return require('playwright'); } catch { /* not on the module path */ }
  if (process.env.PLAYWRIGHT) return require(process.env.PLAYWRIGHT);
  throw new Error('Playwright not found: install it, or set PLAYWRIGHT to its folder (e.g. /opt/node22/lib/node_modules/playwright).');
}

/** The hooks the tool gives the page (`window.__ew`), put at the end of the page's script, inside its scope: the map,
 * the cover, the trails (trail-book.ts), the kills' scenes (walk-chases.ts), the herds' marks (trails; `signs`: badges, rings), the animal view (`animalView`: web/src/animal-view.ts) and the lines (`lines`: web/src/lines.ts), the dead bodies of the takers (web/src/source-slain.ts), the flood's course, god mode (to turn it on, a tool by its name) and the drawing of its waves and storm, the world, its worker and its ground (the page's state, `pageState`: web/src/page-state.ts), the scene clock (`scene`: web/src/scene-clock.ts), the gear (`setGear(n)`, 0 to 4: web/src/gear.ts) and the world's hold (`hold(on)`: the `look` reason of web/src/gear-hold.ts, which the tool takes at the page's start so that the world stands still and steps only by `step`; a tape keeps `togglePlay`) and the layer, the page's programs (`shaders`: the ground bench swaps one, ground.mjs), opening a saved world by URL, the numbers the marks' textures are laid out by (textures.ts `prepare`, read.mjs `marks`) and the places of a cell's row (`layout`: read.mjs `kinds`), the sprite layer and the live clock (`sprites`, `liveTime`: chase.mjs reads the key a body is played by), what the map's plates say each frame (`reads`: the one place the tools read the map's state through, so a rename of its counters is one edit here) the depths the map shows at a scale (`levels`), the picture check (`check`: frame-check.mjs) and the open sea's colour (`seaTo(rgb)`: gesture.mjs paints it magenta to find where the screen shows no plate; `seaTo(null)` gives it back).
 * The shipped page holds none of this. The loading screen is left to the page (`booting`: whether it is up); the picture tools lift it at once
 * (`EARLY_LIFT`, put before the hooks by `site`: they wait for the picture itself, `settle`), the device tool does not, so it tests what the owner sees. */
export const HOOKS = `
holds.add('look', performance.now());
/** What changed since the last call that makes the herds be placed or shown again: the timetable, its squares' groups made, the ground's liquid, the herds the signs hold. */
const churn = (() => { let was = {}; return () => { const h = herdSet, now = { table: h.placed.table, changes: h.placed.changes, liquid: h.ground?.liquidVersion, herds: signs.herds, placing: !!h.placing }, out = Object.keys(now).filter(k => k !== 'placing' && now[k] !== was[k]); was = now; return out.join('+'); }; })();
const unlaid = () => signs.unlaid();
/** The programs of the card as they were made, with when (ms of the page's clock): the debug log's program moments, kept from the page's start. */
const programMade = [];
const slowFrames = [];
/** The blows' marks as they were named, each with the plate pixels drawn by then (hits.mjs). */
const struck = [];
const platesDrawn = () => ({ px: total(BOOK.units.plate), plateMp: total(BOOK.plateMp) / 1e6, plates: total(BOOK.plateMp) / PLATE_SIDE ** 2 });
traceTo((kind, d) => { if (kind === 'program') programMade.push({ ...d, at: performance.now() }); if (kind === 'slow-frame') slowFrames.push({ ...d, at: performance.now() }); if (kind === 'mark') struck.push({ ...d, drawn: platesDrawn() }); });
/** The most levels soft of any cell with a source on the screen, of the version shown: a cell shown from a plate 5 levels coarser is flat. */
const softMost = () => {
  const st = map.st, g = st.grid, shown = st.versions.shown;
  if (!g || !shown) return 0;
  let most = 0;
  for (const cell of choose(g, screenOf(st, g), p => st.store.best(p))) {
    if (cell.resident.slot >= 0) most = Math.max(most, cell.resident.soft);
  }
  return most;
};
/** Why the ground tiles wanted are not all there: for each tile lacking, what needs it (the cells of the view, or the plates of the plan by their least rank: map-plan.ts plateRank), its place in the demand, the depths of the tiles lacking against the depth shown (fine), and the tiles being made that the last demand no more names. */
const groundWhy = () => {
  const st = map.st, g = st.grid, tiles = st.land?.tiles;
  if (!g || !tiles) return null;
  const sc = screenOf(st, g), rankOf = plateRank(g, sc, p => st.store.best(p) !== null), key = t => keyOf(t.depth, t.x, t.y);
  const view = new Set(cellsInView(g, sc, levelsAt(g, sc.cam.s * sc.dpr).fine).flatMap(at => groundUnder(g, at, 0).map(key)));
  const need = new Map();
  for (const w of st.plan?.queue ?? []) for (const t of plateGround(g, w.at)) need.set(key(t), Math.min(need.get(key(t)) ?? Infinity, rankOf(w.at)));
  const depthsN = g.top - g.meta.depths[0] + 1, band = r => (r === undefined ? 'none' : r === Infinity ? 'out' : r < 0 ? 'base' : 'lack ' + (depthsN - Math.floor(r / depthsN)));
  const lacking = {}, at = [], depths = {};
  tiles.demanded.forEach((t, i) => { if (tiles.has(t)) return; const k = view.has(key(t)) ? 'view' : 'plates ' + band(need.get(key(t))); lacking[k] = (lacking[k] ?? 0) + 1; at.push(i); depths[t.depth] = (depths[t.depth] ?? 0) + 1; });
  const demanded = new Set(tiles.demanded.map(key));
  return { lacking, indexes: at, depths, fine: levelsAt(g, sc.cam.s * sc.dpr).fine, groundStep: g.groundStep, ofView: view.size, making: [...tiles.making].length, makingNotDemanded: [...tiles.making].filter(k => !demanded.has(k)).length };
};
window.__ew = { struck: () => struck, platesDrawn, markSeen: m => map.markSeen(m), slowFrames: () => { if (!slowFrames.kept) { slowFrames.kept = true; accounting(true); } return slowFrames; }, groundWhy, rankNow: () => { const st = map.st; return st.grid ? plateRank(st.grid, screenOf(st, st.grid), p => st.store.best(p) !== null) : null; }, unlaid, programs: () => programMade.splice(0), churn, shaders: SHADERS, map, sprites, liveTime: { liveS, liveDiff }, beatNow: () => map.light(), vegetation, walkSource, trailBook, blowBook, chases, herdSet, signs, animalView, lines, gear, holds, fire, god, events, between, scene, slainSource, laid, course, setGod, effects: () => { const s = performance.now() / 1000, m = pageState.world?.meta.cell_m ?? 1; return { wave: waveSpec(events.seen, s, m), storm: stormSpec(events.seen, s, m) }; }, godTool: label => godClasses(() => pageState.live?.kinds ?? []).flatMap(c => c.categories).flatMap(c => c.tools).find(t => t.label === label),
  get world() { return pageState.world; }, get live() { return pageState.live; }, get land() { return pageState.land; }, get playing() { return pageState.playing; },
  setLayer, togglePlay, setGear: n => gear.set(n), hold: on => (on ? holds.add('look', performance.now()) : holds.drop('look')),
  open: u => fetch(u).then(r => r.arrayBuffer()).then(openSaved),
  lattices: { LATTICES, REACH, STAND, ROWS_MOST, PLANES_DOWN, GROUPS, TILE_CELLS, TILE_BLOCKS, BLOCK_CELLS },
  layout: { K, TABLE_ROW, CAUSE_CODE },
  composed: () => map.st.composed,
  fade: { hold: share => map.st.versions.hold(share), fading: () => map.st.versions.fading(), pending: () => map.st.versions.pending !== null },
  seasonMonths: () => { const per = YEAR_MONTHS / YEAR_SEASONS; return per - (Math.floor(pageState.world.meta.frames[0].year * YEAR_MONTHS + 1e-6) % per); },
  booting: () => boot.up,
  levels: pxPerSquare => levelsAt(map.st.grid, pxPerSquare),
  reads: () => { const c = map.cover(); return { composed: map.st.composed, strays: map.st.onScreen.strays, fading: map.st.onScreen.fading, fadeShare: map.st.onScreen.share, level: map.st.onScreen.level, uncoveredPx: c.uncoveredPx, softPx: c.softPx, softMost: softMost(), behind: map.st.versions.shown ? between.epoch - map.st.versions.shown.epoch : 0, waitingForGround: map.gauges()?.waitingForGround ?? 0, settled: map.settled(), unsettled: map.unsettled(),
    sums: { jobs: Object.values(BOOK.jobs).map(total), landed: BOOK.landed.map(total), drawCalls: total(BOOK.drawCalls), composeMs: total(BOOK.compose), composes: total(BOOK.compose + ' n'), plateMp: total(BOOK.plateMp) / 1e6, evicted: total(BOOK.evicted), fences: total(BOOK.fences) } }; },
  book: () => [...Object.values(BOOK.jobs).map(total), total(BOOK.compose), total('programs'), ...Object.values(BOOK.sendMs).map(total), ...Object.values(BOOK.units).map(total), ...Object.values(BOOK.plateParts).map(total), ...Object.values(BOOK.groundFirst).map(total), ...Object.values(BOOK.landParts).map(total), ...Object.values(BOOK.refused).map(total), ...Object.values(BOOK.month).map(total), ...Object.values(BOOK.frame).map(total), ...Object.values(BOOK.stepParts).map(total), total(BOOK.drawCalls), ...Object.values(BOOK.instances).map(total), ...Object.values(BOOK.generations).map(total)],
  dropRight: () => {
    const st = map.st, g = st.grid, sc = screenOf(st, g), mid = (sc.w / 2 - sc.cam.ox) / sc.cam.s, fine = levelsAt(g, sc.cam.s * sc.dpr).fine;
    st.store.retire(slot => slot.at.depth >= fine - 3 && squaresOfPlate(g, slot.at)[0] >= mid);
    st.planDue = true; st.dirty = true; map.invalidate();
    return fine;
  },
  field: () => {
    const st = map.st, fld = st.sharp.field, cells = shownOf(st, st.grid, p => st.store.best(p)).cells;
    return { n: fld.n, lattice: { cols: fld.lattice.cols, rows: fld.lattice.rows, stamp: fld.lattice.stamp, levels: Array.from(fld.lattice.levels) }, count: cells.length,
      cells: cells.map(c => ({ at: c.at, lx: c.lx, ly: c.ly, top: c.top, zoom: c.zoom, high: c.high, res: c.resident, chain: c.chain, lv: [0, 0.5, 1].map(ty => [0, 0.5, 1].map(tx => levelAt(fld, c, tx, ty))) })) };
  },
  seaTo: rgb => { openSea = rgb ? () => rgb : openSeaWas; } };
const openSeaWas = openSea;
window.__ew.check = (${frameCheck})(map, ${JSON.stringify(CHECK)});
`;
/** What the picture tools put before the hooks: the loading screen lifts at once. */
export const EARLY_LIFT = 'boot.end(true);\n';
/** Where the hooks go: the end of the page's script (web/build.mjs). */
export const SCRIPT_END = '})();\n</script>';

/** The programs of the built page, as web/shade wrote them into it: name -> program. */
export function builtShaders() {
  const html = readFileSync(join(process.env.LOOK_DIST ?? join(ROOT, 'web/dist'), 'index.html'), 'utf8');
  const i = html.indexOf('const SHADERS = ') + 16;
  return JSON.parse(html.slice(i, html.indexOf(';\n', i)));
}

/** Copy the built page into `out/look/<name>` with the hooks, its programs replaced by `shaders` (the JSON of
 * web/shade) where given. Extra test hooks run before the page first draws. Returns the folder. */
export function site(name, shaders = null, hooks = '') {
  const dist = process.env.LOOK_DIST ?? join(ROOT, 'web/dist'), dir = join(OUT, name);
  if (!existsSync(join(dist, 'index.html'))) throw new Error('No built page: in web/, run npm run wasm and npm run build.');
  mkdirSync(dir, { recursive: true });
  cpSync(dist, dir, { recursive: true });
  let html = readFileSync(join(dist, 'index.html'), 'utf8');
  const at = html.lastIndexOf(SCRIPT_END);
  if (at < 0) throw new Error('The page has no script end to put the hooks at.');
  html = html.slice(0, at) + EARLY_LIFT + HOOKS + hooks + html.slice(at);
  if (shaders) {
    const i = html.indexOf('const SHADERS = ') + 16, j = html.indexOf(';\n', i);
    html = html.slice(0, i) + shaders + html.slice(j);
  }
  writeFileSync(join(dir, 'index.html'), html);
  return dir;
}

const TYPES = { '.html': 'text/html', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.gz': 'application/gzip', '.js': 'text/javascript' };

/** The headers that isolate the page, so that its world runs on its pool from the first load (web/src/isolated.ts). */
const ISOLATING = { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' };

/** Serve `out/look` on a free port: the sites and the saved worlds (as files, never re-encoded). */
export function serve() {
  return new Promise(ok => {
    const server = createServer((req, res) => {
      const f = join(OUT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
      if (!f.startsWith(OUT) || !existsSync(f)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { ...ISOLATING, 'content-type': TYPES[extname(f)] || 'application/octet-stream' });
      createReadStream(f).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => ok({ server, url: `http://127.0.0.1:${server.address().port}` }));
  });
}

/** `--phone` on the command line: the pages open as on a screen touched with a finger (`(pointer: coarse)`, as a phone or
 * a tablet), which loads the ground's detail at half its side (web/src/detail.ts `SIDE_MOST`). */
const PHONE = process.argv.includes('--phone');
/** The screen of the phone the `--phone` pages stand for (css px): the page sizes its plate arrays and its field's depth by the device's screen, not by the window. */
const PHONE_SCREEN = { width: 390, height: 844 };

const sleep = ms => new Promise(r => setTimeout(r, ms));

/** The longest wait for a page's load event, ms: the full page takes about 45 s to load here. */
const LOAD_MOST_MS = 300000;

/** The browser's flags that draw WebGL2 with Mesa's llvmpipe through EGL: about twice as fast as Chromium's own
 * SwiftShader on every core of a machine with no graphics card, the page opened ten times faster. Needs the system's
 * EGL (`libegl1`, `libegl-mesa0`: docs/workflow.md); without it Chromium falls back to SwiftShader. */
const LLVMPIPE = ['--ignore-gpu-blocklist', '--enable-gpu', '--use-gl=angle', '--use-angle=gl-egl'];

/** A headless browser drawing with llvmpipe; says which renderer it draws with, and warns when it is not llvmpipe. */
export async function launch() {
  const browser = await playwright().chromium.launch({ args: LLVMPIPE }), page = await browser.newPage();
  const renderer = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2'), ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return gl ? gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : 'no WebGL2';
  });
  await page.close();
  console.log(`renderer: ${renderer}`);
  if (!/llvmpipe/.test(renderer)) console.warn('not llvmpipe: pictures take twice as long (install libegl1 libegl-mesa0, docs/workflow.md)');
  return browser;
}
/** In `browser`, the page of `site` on the saved world `world` (both paths under `out/look`, served at `base`), its map
 * `px` css pixels a side (`whole`: [w, h] css px, a phone's screen that the map fills, touched with a finger) with the controls that float over it hidden, once it stands on the world, played `months` months
 * and held (`step`; what the takers do in a month, how often they drink and how long they forage, is counted only as
 * the core steps and is not saved, so a world just opened shows them all at rest); `init` is a script run in the page
 * before its own (clock.mjs). Errors of the page are kept in `page.errors`. */
export async function open(browser, base, site, world, { px = 400, scale = 1, init = null, months = 1, whole = null } = {}) {
  const phone = PHONE || whole !== null, [w, h] = whole ?? [px, px];
  const viewport = whole ? { width: w, height: h } : { width: px + 340, height: px + 200 };
  const page = await (await browser.newContext({ viewport, deviceScaleFactor: scale, hasTouch: phone, screen: whole ? viewport : phone ? PHONE_SCREEN : undefined })).newPage();
  if (init) await page.addInitScript(init);
  page.errors = [];
  page.on('console', m => { if (m.type() === 'error' && !/GPU stall|adapter/i.test(m.text())) page.errors.push(m.text()); });
  // (the page's own note that a card has not finished a frame in 30 s: llvmpipe making its programs, not an error of the page)
  page.on('pageerror', e => { if (!/^gpu: the card .* has not finished a frame of the map/.test(e.message)) page.errors.push('pageerror: ' + e.message); });
  await page.goto(`${base}/${site}/index.html?world=${base}/${world}`, { timeout: LOAD_MOST_MS });
  await page.evaluate(([w, h]) => { Object.assign(document.getElementById('map').style, { width: `${w}px`, height: `${h}px` }); document.getElementById('ui').hidden = true; }, [w, h]);
  await opened(page);
  if (months > 0) await step(page, months);
  return page;
}

/** Wait until the page stands on a world and its ground is made; throws the page's message where the core refused the
 * world (a snapshot of another format, say) and the page says why (wasm/src/world.rs `saved`, web/src/worker.ts). */
export async function opened(page, ms = 300000) {
  const done = await page.waitForFunction(() => {
    const e = window.__ew, msg = document.getElementById('msg');
    if (e && !e.world && msg && !msg.hidden && /^(Not a saved world|A saved|The world (was refused|stopped))/.test(msg.textContent)) return { refused: msg.textContent };
    return e && e.world && e.land && e.land.tiles.rock ? { refused: null } : null;
  }, null, { timeout: ms, polling: 250 });
  const { refused } = await done.jsonValue();
  if (refused) throw new Error(`The page refused the world: ${refused}`);
}

/** Open the saved world at `url` in the running page (`__ew.open`), wait for it, and play it `months` months (as `open`). */
export async function reopen(page, url, months = 1) {
  await page.evaluate(u => { window.__ewWas = window.__ew.world; return window.__ew.open(u); }, url);
  await page.waitForFunction(() => { const e = window.__ew; return e.world && e.world !== window.__ewWas && e.land && e.land.tiles.rock; }, null, { timeout: 300000, polling: 250 });
  if (months > 0) await step(page, months);
}

/** The longest wait for a picture to be whole, ms: the first picture of a page makes its programs (about 1.5 min with
 * llvmpipe), and a fine view over forest draws in tiles. */
const SETTLE_MOST_MS = 900000;

/** The longest wait for the screenshot itself, ms: a card that draws a frame of a fine view in a minute leaves the page's
 * compositor no time for it. */
const SHOT_MOST_MS = 180000;

/** Wait until the picture is whole: no tile and no detail to come, no frame due, the sharp picture drawn; the ms
 * waited, or -1. */
export async function settle(page, most = SETTLE_MOST_MS) {
  const t0 = Date.now(); let calm = 0;
  while (Date.now() - t0 < most) {
    const busy = !(await page.evaluate(() => window.__ew.map.settled()));
    calm = busy ? 0 : calm + 1;
    if (calm >= 4) return Date.now() - t0;
    await sleep(250);
  }
  return -1;
}

/** Put world point (x, y in squares) at the middle of the map, a css pixel `mpp` metres. The page's clock is held at
 * `share` (1: the latest frame) between the last two frames and at `real` s of real time (between.ts `hold`): the
 * water moves with the real time (lib/motion.wgsl), and a held clock never beats (map-clock.ts `waterLive`), so a picture
 * never waits on the water and two pictures of one build show the same water. */
export async function look(page, { x, y, mpp, share = 1, real = 0 }) {
  await page.evaluate(({ x, y, mpp, share, real }) => { const e = window.__ew, m = e.map, cv = document.getElementById('cv'), s = e.world.meta.cell_m / mpp;
    e.between.hold(share, 1000 * real);
    m.st.cam = { s, ox: cv.clientWidth / 2 - x * s, oy: cv.clientHeight / 2 - y * s }; m.st.fitted = false; m.invalidate(); }, { x, y, mpp, share, real });
  await sleep(400);
}

/** The picture of the page's view moved to `real` s of real time by composing the moving water over the picture drawn (at the time `look` set): the page's clock is held at `share` and `real`. Throws
 * where the picture holds no moving water or the beat could not draw. */
export async function beatAt(page, real, share = 1) {
  for (let k = 0; k < 240; k++) {
    const done = await page.evaluate(({ real, share }) => { const e = window.__ew; e.between.hold(share, 1000 * real); return e.beatNow(); }, { real, share });
    if (done) { await sleep(300); return; }
    await sleep(250);
  }
  throw new Error(`water animation drew no picture at ${real} s`);
}

/** Play the world in `page` exactly `months` months (the worker runs them one after another, ahead of anything asked
 * after, and posts a frame after each, `Live.step`, not by the clock), and wait until the page shows the last: what the core counts only as it steps and does not save (a
 * month's load in the channels, its plumes) is then drawn. */
export async function step(page, months) {
  const y0 = await year(page);
  await page.evaluate(m => window.__ew.live.step(m), months);
  await page.waitForFunction(y => window.__ew.world.meta.frames[0].year >= y, y0 + months / 12 - 1e-6, { timeout: 600000, polling: 100 });
  await sleep(1000);
}

/** Rain on the world in `page` as the Flood tool does (god-tools.ts `BRUSH.rain`): `depth` m of liquid at the middle of a
 * brush `radius` m wide at (x, y) in squares, and the stroke ends: the sheet it floods stands on the land at once (the
 * page shows an edit's frame at once). */
export async function rain(page, [x, y, depth, radius]) {
  await page.evaluate(([x, y, depth, radius]) => { const l = window.__ew.live; l.brush(window.__ew.godTool('Flood').code, [[x, y, depth]], radius, -1); l.settle(); }, [x, y, depth, radius]);
  await sleep(8000);
  await page.waitForFunction(() => !window.__ew.between.running(), null, { timeout: 120000, polling: 100 });
}

/** Play the world in `page` exactly `months` months (`step`: the world stands held), and wait until the clock (web/src/between.ts) has
 * blended to the last frame. Returns the world time the last blend runs between, years: from the frame before to the latest
 * (`look` then holds the page at a share of it). */
export async function between(page, months = 1) {
  await step(page, months);
  await page.waitForFunction(() => !window.__ew.between.running(), null, { timeout: 60000, polling: 100 });
  await sleep(1500);
  await page.waitForFunction(() => !window.__ew.between.running(), null, { timeout: 60000, polling: 100 });
  return page.evaluate(() => { const b = window.__ew.between, d = window.__ew.world.meta.days_per_year * 86400; return { from: b.from / d, to: b.to / d }; });
}

/** In `page`, the plumes `list` (each [x, y, kg/s], x and y in squares) in place of the world's: a test of how a plume
 * is drawn (the core lays none yet); [] gives the world's own back at its next frame. */
export async function plumes(page, list) {
  await page.evaluate(list => {
    const e = window.__ew, s = e.land.samples, per = s.across / e.land.tiles.map.w, v = new DataView(new ArrayBuffer(8 * list.length));
    list.forEach(([x, y, kg], i) => { v.setUint32(8 * i, Math.floor(y * per) * s.across + Math.floor(x * per), true); v.setFloat32(8 * i + 4, kg, true); });
    const bytes = new Uint8Array(v.buffer);
    if (e.live) e.live.plumes = bytes;
    e.land.plumesIn(bytes);
    e.map.invalidate();
  }, list);
  await sleep(400);
}

/** The picture of the map now, whole (`settle`), as PNG bytes; written to `out` where given. A picture that is
 * not whole in time is never taken: it throws. */
export async function shot(page, out = null, { away = false, drawn = false } = {}) {
  const waited = drawn ? 0 : await settle(page, SETTLE_MOST_MS);
  if (waited < 0) throw new Error(`the picture was not whole after ${SETTLE_MOST_MS / 1000} s: not taken${out ? ` (${out})` : ''}`);
  // (`drawn`: the map redraws at every frame and is drawn as it should be: `film.mjs` `drawn`. `away`: the pointer leaves the map, so the brush of god mode, which follows it, is not drawn.)
  const { width, height } = page.viewportSize();
  if (away) await page.mouse.move(width - 5, height - 5); else await page.mouse.move(2, 2);
  const png = await (await page.$('#map')).screenshot({ timeout: SHOT_MOST_MS });
  if (out) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, png); }
  return { png, waited };
}

/** The year of the world the page stands on. */
export const year = page => page.evaluate(() => window.__ew.world.meta.frames[0].year);
