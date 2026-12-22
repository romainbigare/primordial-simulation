// The real Alpine route: one page, its saved world and its own atmosphere and Fire tool.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import * as P from './page.mjs';
import { lab, same, sheet } from './lab.mjs';
import { sceneData } from './scene-data.mjs';
import { dates, worlds } from './worlds.mjs';

const [destination, ...args] = process.argv.slice(2);
if (!destination) throw new Error('usage: node look/alpine-proof.mjs NEW_OUT [--world SNAPSHOT] [--px 400] [--fire-only] [--shore-test]');
const options = {};
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--shore-test') { options.shoreTest = true; continue; }
  if (args[i] === '--fire-only') { options.fireOnly = true; continue; }
  if (!['--world', '--px'].includes(args[i]) || !args[i + 1]) throw new Error(`unknown or incomplete option ${args[i]}`);
  options[args[i].slice(2)] = args[++i];
}
const px = Number(options.px ?? 400), out = resolve(destination);
if (!Number.isInteger(px) || px <= 0) throw new Error('--px must be a positive integer');
if (existsSync(out)) throw new Error(`output already exists: ${out}`);
const route = JSON.parse(readFileSync(new URL('../src/alpine-route.json', import.meta.url)));
const specs = sceneData(), set = specs.sets.alpine_lake, world = specs.worlds[set.world];
const scene = name => { const s = set.scenes.find(x => x.name === name); if (!s) throw new Error(`missing route scene ${name}`); return s; };
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
mkdirSync(out, { recursive: true });

async function greyscale(page, png) {
  const data = await page.evaluate(async b64 => {
    const image = new Image(); image.src = `data:image/png;base64,${b64}`; await image.decode();
    const c = new OffscreenCanvas(image.width, image.height), g = c.getContext('2d');
    g.filter = 'grayscale(1)'; g.drawImage(image, 0, 0);
    const blob = await c.convertToBlob({ type: 'image/png' });
    return new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.readAsDataURL(blob); });
  }, png.toString('base64'));
  return Buffer.from(data, 'base64');
}

async function main() {
  const manifest = { route, px, captures: [], errors: [] }, save = () => writeFileSync(join(out, 'proof.json'), JSON.stringify(manifest, null, 2) + '\n');
  const phase = name => { manifest.phase = name; save(); console.log(`phase: ${name}`); };
  async function waitFor(name, task, page = null) {
    phase(name);
    const start = Date.now(), timer = setInterval(async () => {
      const elapsed = Math.round((Date.now() - start) / 1000);
      console.log(`waiting: ${name} ${elapsed}s`);
      if (page) try {
        const state = await page.evaluate(() => ({ unsettled: window.__ew.map.unsettled(), reads: window.__ew.reads(), godPhase: window.__ew.events.phase, year: window.__ew.world?.meta.frames[0].year }));
        (manifest.waitDiagnostics ??= []).push({ name, elapsedSeconds: elapsed, state }); save();
        console.log(`  ${JSON.stringify(state)}`);
      } catch (error) { console.log(`  diagnostic unavailable: ${error}`); }
    }, 60000);
    try { return await task(); } finally { clearInterval(timer); }
  }
  let browser, server;
  try {
    let saved;
    if (options.world) {
      const source = resolve(options.world), file = `alpine-proof-${hash(readFileSync(source)).slice(0, 16)}-${basename(source)}`;
      mkdirSync(join(P.OUT, 'given'), { recursive: true }); copyFileSync(source, join(P.OUT, 'given', file));
      saved = `given/${file}`; manifest.snapshot = { source, sha256: hash(readFileSync(source)) };
    } else {
      saved = worlds(set.world, world, dates(world))[world.at];
      manifest.snapshot = { source: join(P.OUT, saved), sha256: hash(readFileSync(join(P.OUT, saved))) };
    }
    // The label is drawn in the page's 2D overlay; this affects only the tool's copied site.
    P.site('site-alpine-proof', null, 'scaleBar = () => {};');
    ({ server } = await P.serve());
    const address = server.address(), url = `http://127.0.0.1:${address.port}`;
    browser = await P.launch();
    const canvas = await lab(browser), page = await P.open(browser, url, 'site-alpine-proof', saved, { px, months: world.step ?? 1 });
    const identity = await page.evaluate(() => { const m = window.__ew.world.meta; return { seed: m.seed, w: m.w, h: m.h, shape: m.shape, south: m.lat_south, north: m.lat_north, year: m.frames[0].year }; });
    manifest.identity = identity;
    if (identity.seed !== route.world.seed || identity.w !== route.world.size || identity.h !== route.world.size || String(identity.shape).toLowerCase() !== route.world.shape || identity.south !== route.world.band[0] || identity.north !== route.world.band[1] || Math.abs(identity.year - route.world.at) > 1e-6) throw new Error(`snapshot does not match route: ${JSON.stringify(identity)}`);
    await page.evaluate(() => { window.__ew.herdSet.badges = false; window.__ew.map.invalidate(); });
    if (page.errors.length) throw new Error(`page errors on open: ${page.errors.join('; ')}`);
    const captures = [];
    async function take(name, place, mpp, real = 0) {
      const [x, y] = place;
      await P.look(page, { x, y, mpp, real });
      const { png, waited } = await waitFor(`settled picture ${name}`, () => P.shot(page, join(out, `${name}.png`)), page);
      if (page.errors.length) throw new Error(`page errors at ${name}: ${page.errors.join('; ')}`);
      const state = await page.evaluate(({ x, y }) => {
        const e = window.__ew, m = e.world.meta, i = Math.floor(y) * m.w + Math.floor(x), a = e.land.atmosphere.climate;
        return { year: e.world.meta.frames[0].year, held: e.between.now(), camera: e.map.st.cam,
          fogSuitability: a.length >= 4 * (i + 1) ? a[4 * i + 2] : null, cloudSuitability: a.length >= 4 * (i + 1) ? a[4 * i + 3] : null };
      }, { x, y });
      const record = { name, at: place, mpp, realSeconds: real, ...state, waited, sha256: hash(png) };
      manifest.captures.push(record); captures.push({ label: `${name} ${mpp} m/px`, png }); save();
      console.log(`${name}: at ${place}, ${mpp} m/px, year ${state.year}, real ${real}s, fog suitability ${state.fogSuitability}`);
      return png;
    }
    // Hold composition and scale constant among the alternatives. All three decoys are
    // on the same watercourse or lake, so water alone is insufficient.
    async function recognition(reference, title, choices, correct) {
      const cards = choices.map(name => ({ name, image: captures.find(c => c.label.startsWith(name + ' ')).png }));
      const position = card => hash(Buffer.concat([Buffer.from(title), card.image]));
      cards.sort((a, b) => position(a).localeCompare(position(b)));
      const key = cards.map(c => c.name);
      (manifest.recognition ??= {})[title] = { reference, key, correct: 'ABCD'[key.indexOf(correct)] };
      const items = [{ label: 'Reference', png: captures.find(c => c.label.startsWith(reference + ' ')).png }, {}];
      items.push(...cards.map((card, i) => ({ label: 'ABCD'[i], png: card.image })));
      writeFileSync(join(out, title + '.png'), await sheet(canvas, items, 2));
      save();
    }
    if (!options.fireOnly) {
      for (const s of set.scenes) await take(`route-${s.name}`, s.at, s.views[0]);
      const zoomScene = scene(route.proof.zoomScene), zoomPlace = zoomScene.at;
      for (const view of route.zoom) await take(`zoom-${view.label.toLowerCase()}`, zoomPlace, view.mpp);
      const groveMpp = route.zoom.find(v => v.label === 'Grove').mpp;
      const outlet = scene('outlet');
      const stream = await page.evaluate(at => window.__ew.land.tiles.channelCourse(at), outlet.at);
      if (!stream || stream.length < 2) throw new Error('The current drawn outlet has no continuous course to open water');
      manifest.stream = { points: stream.length, length_m: stream.at(-1)[2] }; save();
      for (const [i, fraction] of [0.19, 0.45, 0.62].entries()) {
        const [x, y] = stream.find(point => point[2] >= fraction * stream.at(-1)[2]);
        await take('bend-' + i, [x, y], groveMpp);
      }
      const choices = ['zoom-grove', 'bend-0', 'bend-1', 'bend-2'];
      await recognition('zoom-land', 'blind-land', choices, 'zoom-grove');
      // The alternative waterlines on this lake make the comparison harder
      // than identifying the one river bend which meets standing water.
      if (options.shoreTest) {
        const shores = [[14.92175, 23.35725], [15.09725, 23.34225], [14.59475, 23.28225]];
        for (const [i, at] of shores.entries()) await take('waterline-' + i, at, groveMpp);
        await recognition('zoom-land', 'blind-shore', ['zoom-grove', ...shores.map((_, i) => 'waterline-' + i)], 'zoom-grove');
      }
      const weather = scene(route.proof.weatherScene), weatherMpp = weather.views[0];
      const clear = await take('weather-clear', weather.at, weatherMpp, 0);
      const bank = await take('weather-bank', weather.at, weatherMpp, 80);
      const lifting = await take('weather-lifting', weather.at, weatherMpp, 120);
      const after = await take('weather-after', weather.at, weatherMpp, 160);
      // Moving water and cloud shadow also contribute to these whole-frame differences.
      manifest.weatherDifference = { bank: await same(canvas, clear, bank),
        lifting: await same(canvas, clear, lifting), cleared: await same(canvas, clear, after) };
      // The next January uses the same route and camera positions.
      await waitFor('step six months to winter', () => P.step(page, 6));
      await take('winter', weather.at, weatherMpp);
      for (const view of route.zoom) await take(`winter-zoom-${view.label.toLowerCase()}`, zoomPlace, view.mpp);
      await recognition('winter-zoom-region', 'blind-winter', choices, 'zoom-grove');
    }
    // The first stroke tests the shore. If it cannot ignite, try the downstream opening from the same saved world.
    manifest.fireAttempts = [];
    for (const sceneName of [route.proof.disturbanceScene, route.proof.fireFallbackScene]) {
      if (!sceneName || manifest.fireAttempts.some(a => a.result?.burnt?.length)) break;
      await waitFor(`restore summer for ${sceneName}`, () => P.reopen(page, `${url}/${saved}`, world.step ?? 1));
      await page.evaluate(() => { window.__ew.herdSet.badges = false; });
      const disturbance = scene(sceneName), mpp = disturbance.views[0];
      const before = await take(`fire-${sceneName}-before`, disturbance.at, mpp);
      await waitFor(`step unburnt control at ${sceneName}`, () => P.step(page, 1));
      const control = await take(`fire-${sceneName}-control-one-month`, disturbance.at, mpp);
      await waitFor(`restore summer before Fire at ${sceneName}`, () => P.reopen(page, `${url}/${saved}`, world.step ?? 1));
      await page.evaluate(() => { window.__ew.herdSet.badges = false; window.__ew.between.hold(null); window.__ew.map.invalidate(); });
      await P.look(page, { x: disturbance.at[0], y: disturbance.at[1], mpp, real: 0 });
      await page.evaluate(() => { window.__ew.between.hold(null); window.__ew.map.invalidate(); });
      await page.evaluate(({ at, radius }) => {
        const e = window.__ew, tool = e.godTool('Fire');
        if (!tool) throw new Error('Fire tool unavailable');
        const settled = e.events.settled.bind(e.events), brushed = e.events.brushed.bind(e.events);
        window.__alpineFire = null; window.__alpinePaints = [];
        e.events.brushed = result => { window.__alpinePaints.push({ changed: result.changed, cells: result.cells }); brushed(result); };
        e.events.settled = result => { window.__alpineFire = { burnt: result.burnt, squares: result.squares }; settled(result); };
        e.setGod(true); e.god.pick(tool); e.god.radius = radius;
        if (!e.god.start(at[0], at[1])) throw new Error('Fire stroke did not start');
      }, { at: disturbance.at, radius: route.proof.fireRadiusM });
      phase(`hold Fire at ${sceneName}`);
      await new Promise(ok => setTimeout(ok, route.proof.fireHoldS * 1000));
      await page.evaluate(() => { window.__ew.god.end(); window.__ew.events.whenSettled(() => {}); });
      manifest.fireProgress = await page.evaluate(() => ({ scene: window.__ew.events.phase, paints: window.__alpinePaints, message: { ...window.__ew.god.says } })); save();
      await waitFor(`Fire settlement at ${sceneName}`, () => page.waitForFunction(() => !window.__ew.events.busy(), null, { timeout: 600000, polling: 250 }));
      const attempt = await page.evaluate(() => ({ result: window.__alpineFire ?? null, message: { ...window.__ew.god.says } }));
      manifest.firePending = { scene: sceneName, ...attempt }; delete manifest.fireProgress; save();
      await page.evaluate(() => window.__ew.setGod(false));
      if (!attempt.result?.burnt?.length) {
        manifest.fireAttempts.push({ scene: sceneName, ...attempt, ignited: false }); delete manifest.firePending; save();
        continue;
      }
      await waitFor(`step one month after Fire at ${sceneName}`, () => P.step(page, 1));
      const yearBeforeSave = await P.year(page), savedName = `fire-${sceneName}-after.bin.gz`;
      const download = await waitFor(`save burnt world at ${sceneName}`, async () => {
        const ready = page.waitForEvent('download', { timeout: 600000 });
        await page.evaluate(() => document.getElementById('save').click());
        return ready;
      });
      await download.saveAs(join(out, savedName));
      const bytes = readFileSync(join(out, savedName));
      if (!bytes.length) throw new Error('Save returned an empty snapshot');
      const rel = `given/alpine-fire-${hash(bytes).slice(0, 16)}.bin.gz`;
      mkdirSync(join(P.OUT, 'given'), { recursive: true }); copyFileSync(join(out, savedName), join(P.OUT, rel));
      attempt.snapshot = { file: savedName, sha256: hash(bytes), year: yearBeforeSave };
      manifest.firePending = { scene: sceneName, ...attempt }; save();
      await waitFor(`reopen burnt world at ${sceneName}`, () => P.reopen(page, `${url}/${rel}`, 0));
      const reopenedYear = await P.year(page);
      if (Math.abs(reopenedYear - yearBeforeSave) > 1e-6) throw new Error(`saved year ${yearBeforeSave} reopened as ${reopenedYear}`);
      await page.evaluate(() => { window.__ew.herdSet.badges = false; window.__ew.map.invalidate(); });
      attempt.snapshot.reopenedYear = reopenedYear;
      const after = await take(`fire-${sceneName}-after-one-month`, disturbance.at, mpp);
      manifest.fireAttempts.push({ scene: sceneName, ...attempt, differenceFromControl: await same(canvas, control, after), differenceFromBefore: await same(canvas, before, after) }); delete manifest.firePending; save();
    }
    phase('assemble contact sheets');
    for (const [name, items, cols] of [
      ['route', captures.filter(c => c.label.startsWith('route-')), 3],
      ['zoom', captures.filter(c => c.label.startsWith('zoom-') || c.label.startsWith('winter-zoom-')), route.zoom.length],
      ['conditions', captures.filter(c => /^(weather-|winter |fire-)/.test(c.label)), 3],
    ]) {
      if (!items.length) continue;
      writeFileSync(join(out, `${name}-colour.png`), await sheet(canvas, items, cols));
      const grey = []; for (const item of items) grey.push({ ...item, png: await greyscale(canvas, item.png) });
      writeFileSync(join(out, `${name}-greyscale.png`), await sheet(canvas, grey, cols));
    }
    manifest.errors.push(...page.errors); phase('complete');
  } catch (error) { manifest.errors.push(String(error)); throw error; }
  finally { save(); if (browser) await browser.close(); if (server) server.close(); }
}
await main();
