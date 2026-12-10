// The ground the animals walk on (web/src/walk/walk-nav.ts), looked at on the page's own world: what the 8 m tiles keep of the
// rivers, the walls of a body of three sizes drawn over the map, and the ms of a way. A debug build of the page only: the
// hooks are put into a copy of the built page (`site`), never into the page itself. `node look/nav.mjs OUT` in web/.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import * as P from './page.mjs';
import { worlds, dates } from './worlds.mjs';

const SCENES = JSON.parse(readFileSync(new URL('./scenes.json', import.meta.url), 'utf8'));
/** The hooks added to the page's copy: the walk's reader of the ground, made once a world is open. */
const HOOKS = `
window.__navLib = { channelAt, WalkNav };
window.__navMake = () => { const c = coverOf(() => pageState.live?.kinds?.field ?? null, pageState.land.tiles.map.cell_m); return (window.__nav = navOf(pageState.land, c.canopy, c.undergrowth)); };
`;
/** The page's script end (web/build.mjs), where `P.site` puts its own hooks. */
const SCRIPT_END = '})();\n</script>';
/** The bodies the walls are drawn for: the page's own takers of the masses nearest `KINDS_KG` (2, 49 and 280 kg), with the core's `standM`,
 * `perMJ`, `walkMs` and `restW` of each slot (view/src/herds.rs), read from the page once a world is open (`bodiesOf`); a kind's length is
 * its standing height over `stand_lengths` (0.5). */
const KINDS_KG = [2, 49, 280];
let BODIES = [];
async function bodiesOf(page) {
  BODIES = await page.evaluate(kinds => {
    const slots = window.__ew.creatures.after.cells.flatMap(c => c.slots).filter(s => s.adults > 0 && s.restW > 0);
    return kinds.map(kg => {
      const s = slots.reduce((best, t) => (Math.abs(Math.log(t.adultKg / kg)) < Math.abs(Math.log(best.adultKg / kg)) ? t : best));
      return { kg: s.adultKg, lengthM: s.standM / 0.5, standM: s.standM, perMJ: s.perMJ, walkMs: s.walkMs, restW: s.restW };
    });
  }, KINDS_KG);
  say(JSON.stringify(BODIES));
}

/** The speed (m/s) of each body going straight up a slope of each rise over run in `SLOPES`, from a walk over a ramp. */
const SLOPES = [0, 0.1, 0.2, 0.3, 0.5, 0.8];
async function speeds(page) {
  return page.evaluate(({ bodies, slopes }) => {
    const side = 256, texel = 2000 / side;
    return slopes.map(rise => {
      const lie = { x: 0, y: 0, texel, h: new Float32Array(side * side), sd: new Float32Array(side * side).fill(6e4), code: new Uint16Array(side * side), pond: new Int16Array(side * side).fill(-1) };
      for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) lie.h[j * side + i] = -rise * (i + 0.5) * texel;
      const nav = new window.__navLib.WalkNav({ squares: [1, 1], cellM: 2000, texelM: texel, across: 16, sampleM: 125, stepMost: 21, tileSide: side, laws: window.__ew.land.laws,
        tile: () => lie, pondLevels: () => new Float32Array(0), flowAt: () => 0, floodAt: () => 0, canopy: () => 0, undergrowth: () => 0, stamp: () => 0 });
      // (The ground falls to the east, so heading west is up it.)
      return { rise, speeds: bodies.map(b => +(b.walkMs * nav.speedShare(b, 1000, 1000, Math.PI)).toFixed(3)) };
    });
  }, { bodies: BODIES, slopes: SLOPES });
}

/** The places of the page's world (squares), and the views (m a css pixel) the walls are drawn at. */
const PLACES = { river: [26.5, 14.6], pond: [19.5, 13.5], mountain: [19.03, 16.34], flood: [26.2, 14.55] };
const VIEWS = [5, 1, 0.3];
/** The rain of the flood scene: [x, y (squares), depth m, radius m]. */
const RAIN = [26.2, 14.55, 2.0, 2000];

const say = (...a) => console.log(...a);

/** What the 8 m tiles keep of the world's rivers, over every square: the samples that run liquid (`flowAt` over 0), of those
 * the ones whose water is wider than a texel, a stride of each body and a hair, and how many of them show as liquid
 * in some texel of the tiles (`depthAt` over 0 at its centre). */
async function measure(page) {
  return page.evaluate(async bodies => {
    const e = window.__ew, land = e.land, tiles = land.tiles, nav = window.__nav, { channelAt } = window.__navLib;
    const m = tiles.map, per = land.samples.across / m.w, side = tiles.meta.size, most = tiles.meta.step_most, wide = 2 * most + 1;
    const texelM = m.cell_m / side, across = land.samples.across, sampleM = land.sampleM;
    const own = t => Math.floor((t + 0.5) * (texelM / sampleM));
    const named = new Set(), wet = new Set(), t0 = performance.now();
    let texels = 0, channel = 0, wetTexels = 0, ms = 0, tilesMade = 0, pondTexels = 0;
    const levels = tiles.pondLevels, pond = { texels: 0, at: [0, 0], deepest: 0 };
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
      let lie = null;
      for (let i = 0; i < 4000 && !(lie = tiles.navTile(x, y)); i++) await new Promise(r => setTimeout(r, 15));
      if (!lie) throw new Error(`no tile ${x} ${y}`);
      tilesMade++;
      let here = 0, sx = 0, sy = 0, deepest = 0;
      for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
        const o = j * side + i, code = lie.code[o], p = lie.pond[o], depth = p >= 0 ? levels[p] - lie.h[o] : 0;
        if (depth > 0) { here++; sx += i; sy += j; deepest = Math.max(deepest, depth); }
        texels++;
        if (!code) continue;
        channel++;
        const k = own(x * side + i) + ((code - 1) % wide) - most + (own(y * side + j) + Math.floor((code - 1) / wide) - most) * across;
        named.add(k);
        if (nav.depthAt((x * side + i + 0.5) * texelM, (y * side + j + 0.5) * texelM) > 0) { wetTexels++; wet.add(k); }
      }
      pondTexels += here;
      // (The biggest pond that is not the sea: under a half of its square, and shallower than 60 m.)
      if (here > pond.texels && here < side * side / 2 && deepest < 60) Object.assign(pond, { texels: here, at: [(x * side + sx / here + 0.5) * texelM / m.cell_m, (y * side + sy / here + 0.5) * texelM / m.cell_m], deepest });
    }
    ms = performance.now() - t0;
    const rows = [];
    const widths = [0, 0.1, 0.3, 0.6, 1, texelM];
    for (const w of widths) rows.push({ least_width_m: w, samples: 0, named: 0, wet: 0 });
    let running = 0;
    for (let k = 0; k < across * land.samples.down; k++) {
      const q = land.flowAt(k);
      if (!(q > 0)) continue;
      running++;
      const c = channelAt(land.laws, q);
      for (const r of rows) if (c.width >= r.least_width_m) { r.samples++; if (named.has(k)) r.named++; if (wet.has(k)) r.wet++; }
    }
    return { texelM, sampleM, tilesMade, texels, channelTexels: channel, wetTexels, running, pondTexels, pond, rows, tileMs: ms / tilesMade, bytesATile: 12 * side * side };
  }, BODIES);
}

/** The walls of `body` over the map as it stands, drawn on a canvas laid over it: red where the body cannot go for liquid, orange where for the
 * slope, blue where it wades (the liquid takes a share of its speed), pale yellow where a climb takes it under half its speed. Returns the
 * points counted of each (`n` all, `steep` and `liquid` walls, `wade`, `costly`). */
async function walls(page, mpp, body) {
  return page.evaluate(async ({ mpp, body }) => {
    const e = window.__ew, m = e.map, cv = document.getElementById('cv'), nav = window.__nav, cell = e.world.meta.cell_m, tiles = e.land.tiles;
    const w = cv.clientWidth, h = cv.clientHeight, sq = x => Math.floor(x / cell), at = (px, py) => [((px - m.st.cam.ox) / m.st.cam.s) * cell, ((py - m.st.cam.oy) / m.st.cam.s) * cell];
    const [x0, y0] = at(0, 0), [x1, y1] = at(w, h);
    for (let cy = sq(y0); cy <= sq(y1); cy++) for (let cx = sq(x0); cx <= sq(x1); cx++) {
      for (let i = 0; i < 4000 && !tiles.navTile(cx, cy); i++) await new Promise(r => setTimeout(r, 15));
    }
    let o = document.getElementById('walls');
    if (!o) { o = document.createElement('canvas'); o.id = 'walls'; Object.assign(o.style, { position: 'absolute', left: '0', top: '0', pointerEvents: 'none' }); document.getElementById('map').appendChild(o); }
    o.width = w; o.height = h;
    const g = o.getContext('2d'), soft = { ...body, standM: 1e9, kg: 1e9 }, step = 2, count = { n: 0, steep: 0, liquid: 0, wade: 0, costly: 0 };
    for (let py = 0; py < h; py += step) for (let px = 0; px < w; px += step) {
      const [x, y] = at(px + step / 2, py + step / 2);
      const steep = nav.wall(soft, x, y), wall = nav.wall(body, x, y);
      const wades = nav.depthAt(x, y) > 0.02 * body.standM && nav.speedShare(body, x, y) < 0.97, costly = !wall && !wades && nav.speedShare(body, x, y) < 0.5;
      const colour = steep ? 'rgba(255,140,0,0.55)' : wall ? 'rgba(230,0,0,0.55)' : wades ? 'rgba(0,90,255,0.45)' : costly ? 'rgba(255,230,0,0.3)' : null;
      count.n++; count.steep += +steep; count.liquid += +(wall && !steep); count.wade += +(!wall && wades); count.costly += +costly;
      if (colour) { g.fillStyle = colour; g.fillRect(px, py, step, step); }
    }
    return count;
  }, { mpp, body });
}

/** Ms of a way across the river valley: pairs of points `apart` m from each other, for each body, with a budget of `budgetMs`. */
async function timing(page, apart, budgetMs) {
  return page.evaluate(async ({ bodies, apart, budgetMs, at }) => {
    const e = window.__ew, nav = window.__nav, cell = e.world.meta.cell_m, tiles = e.land.tiles, out = [];
    const cx = at[0] * cell, cy = at[1] * cell;
    for (let i = 0; i < 4000 && !tiles.navTile(Math.floor(cx / cell), Math.floor(cy / cell)); i++) await new Promise(r => setTimeout(r, 15));
    for (const b of bodies) {
      const times = { straight: [], search: [], none: [] };
      for (let n = 0, kept = 0; n < 600 && kept < 60; n++) {
        // (Pairs `apart` m from each other, about the valley's middle, that neither stands in a wall.)
        const a = n * 2.399963, r = 0.5 * apart, mid = [cx + 0.4 * apart * Math.cos(3 * a), cy + 0.4 * apart * Math.sin(3 * a)];
        const from = [mid[0] + r * Math.cos(a), mid[1] + r * Math.sin(a)], to = [mid[0] - r * Math.cos(a), mid[1] - r * Math.sin(a)];
        if (nav.wall(b, from[0], from[1]) || nav.wall(b, to[0], to[1])) continue;
        kept++;
        let t0 = performance.now(), way = nav.path(b, from, to, budgetMs);
        // (A tile not made yet: asked for, so ask again.)
        for (let tries = 0; way === null && tries < 40; tries++) { await new Promise(r => setTimeout(r, 25)); t0 = performance.now(); way = nav.path(b, from, to, budgetMs); }
        const ms = performance.now() - t0;
        (way === null ? times.none : way.length === 2 ? times.straight : times.search).push(ms);
      }
      const stat = v => v.length ? { n: v.length, meanMs: v.reduce((s, x) => s + x, 0) / v.length, maxMs: Math.max(...v) } : { n: 0 };
      out.push({ kg: b.kg, straight: stat(times.straight), search: stat(times.search), none: stat(times.none) });
    }
    return out;
  }, { bodies: BODIES, apart, budgetMs, at: PLACES.river });
}

/** The page of the nav build on the owner's world (the page's own: seed 1, 32, band 20,65, takers in year 10), with the walk's reader made
 * (`window.__nav`): `{ page, close }`. */
export async function openNav() {
  const world = { ...SCENES.worlds.seed1, run: SCENES.worlds.seed1.run.map(v => (v === '52' ? '10' : v)) }, at = worlds('seed1_takers10', world, dates(world))[world.at];
  const dir = P.site('site-nav'), file = join(dir, 'index.html');
  const html = readFileSync(file, 'utf8'), i = html.lastIndexOf(SCRIPT_END);
  writeFileSync(file, html.slice(0, i) + HOOKS + html.slice(i));
  const { server, url } = await P.serve(), browser = await P.launch();
  const page = await P.open(browser, url, 'site-nav', at, { px: 400 });
  await page.evaluate(() => window.__navMake());
  return { page, close: async () => { await browser.close(); server.close(); } };
}

/** `nav OUT`: the measurements (nav.json) and the pictures of the walls (`walls_<place>_<mpp>_<kg>.png`, with `map_...` the map alone). */
export async function nav(out) {
  mkdirSync(out, { recursive: true });
  const { page, close } = await openNav();
  try {
    const result = {}, shares = {};
    // Warm a far view first (the first picture makes the page's programs).
    await P.look(page, { x: 16, y: 16, mpp: 85 });
    await P.settle(page);
    await bodiesOf(page);
    result.bodies = BODIES;
    result.speeds = await speeds(page);
    say(JSON.stringify(result.speeds));
    if (process.env.NAV_MEASURE !== 'no') { result.measure = await measure(page); say(JSON.stringify(result.measure)); if (result.measure.pond.texels) PLACES.pond = result.measure.pond.at; }
    if (process.env.NAV_TIMING !== 'no') { result.timing = await timing(page, 500, 100); say(JSON.stringify(result.timing)); }
    if (process.env.NAV_PICTURES === 'no') { writeFileSync(join(out, 'timing.json'), JSON.stringify(result, null, 1)); return; }
    const flood = process.env.NAV_FLOOD !== 'no';
    for (const [name, [x, y]] of Object.entries(PLACES)) {
      if (process.env.NAV_ONLY && !process.env.NAV_ONLY.split(',').includes(name)) continue;
      if (name === 'flood') { if (!flood) continue; await P.rain(page, RAIN); await page.evaluate(() => window.__navMake()); }
      for (const mpp of VIEWS) {
        await P.look(page, { x, y, mpp });
        await P.settle(page);
        await page.evaluate(() => { const o = document.getElementById('walls'); if (o) o.remove(); });
        await P.shot(page, join(out, `map_${name}_${mpp}.png`), { away: true });
        for (const b of BODIES) {
          shares[`${name}_${mpp}_${Math.round(b.kg)}`] = await walls(page, mpp, b);
          await P.shot(page, join(out, `walls_${name}_${mpp}_${Math.round(b.kg)}.png`), { away: true });
          await page.evaluate(() => document.getElementById('walls').remove());
        }
        say(`${name} ${mpp}`);
        writeFileSync(join(out, 'shares.json'), JSON.stringify(shares, null, 1));
      }
    }
    writeFileSync(join(out, 'nav.json'), JSON.stringify(result, null, 1));
    if (page.errors.length) say('page errors:', page.errors.slice(0, 5));
  } finally { await close(); }
}

if (process.argv[1].endsWith('nav.mjs')) await nav(process.argv[2]);
