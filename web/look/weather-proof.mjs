// Deterministic pictures of the page's local atmosphere, its clocks and its terrain cache.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import * as P from './page.mjs';
import { lab, same, sheet } from './lab.mjs';
import { sceneData } from './scene-data.mjs';

const [destination, ...args] = process.argv.slice(2);
if (!destination) throw new Error('usage: node look/weather-proof.mjs NEW_OUT --world SNAPSHOT [--manifest JSON | --set NAME] [--px 340]');
const options = {};
for (let i = 0; i < args.length; i++) {
  if (!['--world', '--manifest', '--set', '--px'].includes(args[i]) || !args[i + 1]) throw new Error(`unknown or incomplete option ${args[i]}`);
  options[args[i].slice(2)] = args[++i];
}
if (!options.world || (!!options.manifest === !!options.set)) throw new Error('supply --world and exactly one of --manifest or --set');
const out = resolve(destination), px = Number(options.px ?? 340);
if (existsSync(out)) throw new Error(`output already exists: ${out}`);
if (!Number.isInteger(px) || px < 32 || px > 2048) throw new Error('--px must be an integer between 32 and 2048');
const specs = sceneData();
const config = options.manifest ? JSON.parse(readFileSync(resolve(options.manifest), 'utf8')) : (() => {
  const set = specs.sets[options.set];
  if (!set) throw new Error(`unknown scene set ${options.set}`);
  return { sites: set.scenes.map(s => ({ name: s.name, at: s.at, mpp: s.views?.[0] ?? set.views[0] })) };
})();
const sites = config.sites, months = config.months ?? [0, 3, 6], times = config.times ?? [0, 40, 80, 120, 160];
if (!Array.isArray(sites) || !sites.length || sites.some(s => !/^[a-z0-9_-]+$/i.test(s.name) || !Array.isArray(s.at) || s.at.length !== 2 || s.at.some(x => !Number.isFinite(x)) || !(s.mpp > 0))) throw new Error('sites need unique safe names, finite at [x,y] and positive mpp');
if (new Set(sites.map(s => s.name)).size !== sites.length) throw new Error('site names must be unique');
if (!Array.isArray(months) || !months.length || months.some((m, i) => !Number.isInteger(m) || m < 0 || (i && m <= months[i-1]))) throw new Error('months must be distinct ascending nonnegative integer offsets');
if (!Array.isArray(times) || !times.length || times.some(t => !Number.isFinite(t) || t < 0) || new Set(times).size !== times.length) throw new Error('times must be distinct nonnegative seconds');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const bytes = readFileSync(resolve(options.world)), sourceHash = hash(bytes), saved = `given/weather-proof-${sourceHash.slice(0,16)}-${basename(options.world)}`;
mkdirSync(out, { recursive: true }); mkdirSync(join(P.OUT, 'given'), { recursive: true }); copyFileSync(resolve(options.world), join(P.OUT, saved));
const proof = { snapshot: { path: resolve(options.world), sha256: sourceHash }, px, config: { sites, months, times, initialStep: config.initialStep ?? 0, badges: config.badges ?? false, compareBadges: config.compareBadges ?? false }, captures: [], comparisons: [], series: [], errors: [], complete: false, limitations: [
  'The time anchor is presentation seconds held by the picture tool; it is not simulation weather time.',
  'Pixel differences cover the middle 80% of the image and also include water, light and other animated layers; they do not isolate fog or gusts.',
  'The atmosphere is a visual response to local world fields, not a simulation of individual clouds.',
  'Ground and plate counters are observational evidence; unchanged counts do not establish that every cache or worker was idle.'
] };
// Counters start after the first settled frame at each camera. Panning to the site
// and stepping the world are allowed to request ground before this interval.
function series(records) {
  const start = records[0], last = records.at(-1);
  const same = read => records.every(r => read(r) === read(start));
  return {
    site: start.site, monthOffset: start.monthOffset,
    yearHeld: same(r => r.year), terrainHeld: same(r => r.rockVersion),
    maxUncoveredPx: Math.max(...records.map(r => r.reads.uncoveredPx)),
    allSettled: records.every(r => r.reads.settled),
    plateMp: last.reads.sums.plateMp - start.reads.sums.plateMp,
    exactRepeat: start.sha256 === last.sha256,
  };
}
const save = () => writeFileSync(join(out, 'weather-proof.json'), JSON.stringify(proof, null, 2) + '\n');
let server, browser;
try {
  P.site('site-weather-proof', null, `${config.scaleBar === true ? '' : 'scaleBar = () => {};'}\nwindow.__ew.airPhase = airPhase;`);
  ({ server } = await P.serve());
  const url = `http://127.0.0.1:${server.address().port}`;
  browser = await P.launch();
  const canvas = await lab(browser);
  const page = await P.open(browser, url, 'site-weather-proof', saved, { px, months: config.initialStep ?? 0 });
  await page.evaluate(badges => { window.__ew.herdSet.badges = badges; window.__ew.map.invalidate(); }, config.badges ?? false);
  proof.identity = await page.evaluate(() => { const m = window.__ew.world.meta; return { seed:m.seed, width:m.w, height:m.h, shape:m.shape, south:m.lat_south, north:m.lat_north, year:m.frames[0].year }; });
  const captures = new Map();
  async function take(site, month, real, suffix = '') {
    await P.look(page, { x:site.at[0], y:site.at[1], mpp:site.mpp, real });
    const name = `${site.name}-m${month}-t${String(real).replace('.', '_')}${suffix}`;
    const before = await page.evaluate(() => { const e = window.__ew; return { year:e.world.meta.frames[0].year, hold:e.holds.why(), reads:e.reads(), rockVersion:e.land.tiles.rockVersion, arrivals:e.land.tiles.arrivals }; });
    const { png, waited } = await P.shot(page, join(out, name + '.png'));
    const state = await page.evaluate(({ at, real }) => {
      const e = window.__ew, m = e.world.meta, i = Math.floor(at[1]) * m.w + Math.floor(at[0]), a = e.land.atmosphere.climate;
      const s = e.map.st.season;
      const localFall = Array.from(s.air.fallEnd.slice(4*i, 4*i+4));
      const target = { leafLoss:s.lossEnd[i], thaw:s.thawEnd[i], drying:s.dryChangeEnd[i], litter:s.air.litterEnd[i] };
      return { year:m.frames[0].year, hold:e.holds.why(), held:e.between.now(), airPhase:e.airPhase(real * 1000), camera:e.map.st.cam, reads:e.reads(), rockVersion:e.land.tiles.rockVersion, arrivals:e.land.tiles.arrivals,
        target, localFall, localClimate:a.length >= 4*(i+1) ? Array.from(a.slice(4*i,4*i+4)) : null };
    }, { at:site.at, real });
    const record = { name, site:site.name, monthOffset:month, realSeconds:real, before, ...state, waitedMs:waited, sha256:hash(png) };
    proof.captures.push(record); captures.set(name, png); save();
    if (page.errors.length) throw new Error(page.errors.join('; '));
    console.log(`${name}: year ${state.year}, phase ${state.airPhase}, hold ${state.hold}, rock ${state.rockVersion}`);
    return { name, png };
  }
  async function compare(a, b, kind) {
    proof.comparisons.push({ kind, from:a.name, to:b.name, ...await same(canvas, a.png, b.png) }); save();
  }
  let advanced = 0;
  for (const month of months) {
    if (month > advanced) await P.step(page, month - advanced);
    advanced = month;
    for (const site of sites) {
      const start = proof.captures.length;
      let first, previous;
      for (const real of times) {
        const shot = await take(site, month, real);
        first ??= shot;
        if (previous) await compare(previous, shot, 'consecutive-time');
        previous = shot;
      }
      const repeat = await take(site, month, times[0], '-repeat');
      await compare(first, repeat, 'same-anchor-repeat');
      proof.series.push(series(proof.captures.slice(start))); save();
      if (config.compareBadges) {
        await page.evaluate(on => { window.__ew.herdSet.badges = on; window.__ew.map.invalidate(); }, !(config.badges ?? false));
        const overlay = await take(site, month, times[0], '-badges-toggled');
        await compare(first, overlay, 'badges-overlay');
        await page.evaluate(on => { window.__ew.herdSet.badges = on; window.__ew.map.invalidate(); }, config.badges ?? false);
      }
      const reference = `${site.name}-m${months[0]}-t${String(times[0]).replace('.', '_')}`;
      if (month !== months[0]) await compare({ name:reference, png:captures.get(reference) }, first, 'season');
      const cards = times.map(real => { const name = `${site.name}-m${month}-t${String(real).replace('.', '_')}`; return { label:`${real} s`, png:captures.get(name) }; });
      writeFileSync(join(out, `${site.name}-m${month}-sheet.png`), await sheet(canvas, cards, Math.min(4, cards.length)));
    }
  }
  if (page.errors.length) throw new Error(page.errors.join('; '));
  proof.complete = true;
} catch (error) { proof.errors.push(String(error)); throw error; }
finally { save(); if (browser) await browser.close(); if (server) server.close(); }
