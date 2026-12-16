// `node look/season.mjs OUT [flags]`: a season change at real time on a small, fast world, measured (branch wp19-season-smooth).
//
// The page's clock is held and its animation frames are given one at a time (gesture.mjs `STEPPER`, 60 a second of the page's clock),
// and the world's months are stepped on the clock of real time (`MONTH_FRAMES`: a month every 10 s, a season every 30 s), so the
// card's speed here changes how soon plates land, never the timeline. Each composed frame, the plates the screen is composed of (the
// version shown and, in a fade, the one fading in; no live layer, the water as drawn) are drawn again into a texture of the canvas's size
// and read back (`SAMPLER`), and compared with the frame before at a still camera:
//   (a) smoothness: the most a pixel's channel changed in one frame (of 255), the pixels over 2 and 4, and the mean change: its sum over the
//       run says how the whole change is spread in time (the seconds from 10 % to 90 % of it);
//   (b) the plates' work: megapixels drawn (the page's own book), the GPU memory by label;
//   (c) the page thread's ms in composing (the book), a frame's draw calls.
// An option is a way of showing the season (`--options`), set in the page by hooks of this tool only:
//   base   today: a version a season, faded in over SEASON_FADE_MS;
//   long   a version a season, faded in over `--long` ms (most of the season);
//   month  a version a month (each month a season of its own), faded in over `--month` ms (most of the month).
// An option named with `+pan` (`long+pan`) pans the view for `PAN_FRAMES` frames from frame `--pan` (600): the plates' work of a pan while a fade runs, or not.
// Out: OUT/season.json (each frame, each option's summary), OUT/<option>_<mpp>_f<frame>.png (the plates at `--pictures` frames).
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import * as P from './page.mjs';
import { CLOCK } from './clock.mjs';
import { STEPPER } from './gesture.mjs';
import { worlds } from './worlds.mjs';

const [out, ...rest] = process.argv.slice(2), flags = {};
for (let i = 0; i < rest.length; i++) if (rest[i].startsWith('--')) flags[rest[i].slice(2)] = rest[++i];
if (!out) throw new Error('usage: node look/season.mjs OUT [--options base,long,month] [--views 1] [--at X,Y] [--frames 2160] [--pan F] [--pictures F,F] [--px 400]');

/** The world: the page's own laws on 12 x 12 squares (seed 1, band 40 to 68: land at about -2 °C in winter and 14 °C in summer, so leaves turn, snow comes, and forest with the eight kinds), made in 4 s;
 * saved in August of year 11, and the page plays it one month: September, the last month of summer. */
const WORLD = { run: ['--seed', '1', '--size', '12', '--band', '40,68', '--roster'], at: 11 + 7 / 12 };
/** Frames a second of the page's clock, and a month at real time (a year in 120 s), in frames. */
const FPS = 60, MONTH_FRAMES = 600;
/** The first month is stepped at this frame (the season turns: October), then one every `MONTH_FRAMES` (January, the next season, at 1920). */
const FIRST_MONTH = 120;
/** A pan: frames, and css px a second (to the east). */
const PAN_FRAMES = 120, PAN_PX_S = 300;
/** The longest wait for a world opened again to stand, real ms. */
const OPEN_MOST_MS = 180000;
/** How far from its saved date a world opened again may stand, years (a day). */
const DATE_SLACK_Y = 1 / 365;
/** Real ms between two frames (the card works meanwhile). */
const REAL_MS = 15;

const options = (flags.options ?? 'base,long,month').split(','), views = (flags.views ?? '1').split(',').map(Number);
const frames = +(flags.frames ?? 2400), px = +(flags.px ?? 400), panFrame = +(flags.pan ?? 600);
const pictures = new Set((flags.pictures ?? '').split(',').filter(Boolean).map(Number));
const fades = { base: null, long: +(flags.long ?? 25000), month: +(flags.month ?? 7000) };
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));
mkdirSync(out, { recursive: true });

/** The tool's hooks, after the page's (page.mjs `HOOKS`, same scope): the options and the sampler. */
const SAMPLER = `
window.__season = (() => {
  const st = map.st, opt = { fadeMs: null, monthly: false, gapMs: null };
  // The options: a version's fade (a season's: SEASON_FADE_MS) and a version for each month (each month is a season of its own to the clock).
  let wrapped = false;
  const wrap = () => {
    if (wrapped || !st.versions) return; wrapped = true;
    const begin = st.versions.begin.bind(st.versions);
    st.versions.begin = (...a) => { const fadeMs = a[a.length - 1]; return begin(...a.slice(0, -1), fadeMs === SEASON_FADE_MS && opt.fadeMs !== null ? opt.fadeMs : fadeMs); };
    const arrive = between.arrive.bind(between);
    // \`gapMs\`: the month's frame blends as at the real-time gear (the tools' hold makes a frame's gap 0: a blend of BLEND_LEAST_MS).
    between.arrive = (worldS, gap, blend, season, ...rest) => arrive(worldS, opt.gapMs !== null && blend ? opt.gapMs : gap, blend, opt.monthly ? Math.round(worldS / (pageState.world.meta.days_per_year * 86400 / 12)) : season, ...rest);
  };
  // The sampler: the plates of the screen drawn again into a texture each composed frame, read back, against the frame before.
  let tex = null, compose = null, prev = null, seen = -1, chain = Promise.resolve(), on = false;
  const rows = [], pics = new Map();
  let want = new Set();
  const sample = () => {
    const g = st.gpu, grid = st.grid, v = st.versions;
    if (!on || !g || !grid || !st.arrays || !st.compose || !v.shown || st.composed === seen) return;
    seen = st.composed;
    const sc = screenOf(st, grid), gl = g.back.gl, W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
    if (!tex || tex.w !== W || tex.h !== H) { if (tex) g.drop(tex); tex = g.texture('season check', W, H, 'rgba8unorm', 1, 1, true); compose = new st.compose.constructor(st.compose.placing); }
    const kept = shownOf(st, grid, p => st.store.best(p));
    if (!kept) return;
    gl.disable(gl.SCISSOR_TEST);
    const season = ver => st.season.binds(g, st.layer, ver.cover, st.globe !== null);
    compose.screen(g, st.arrays.colour, kept, sc, 1, tex, season(v.shown));
    const fading = v.fading(), share = v.faded(performance.now());
    if (fading) compose.screen(g, st.arrays.colour, shownOf(st, grid, p => freshSlot(st, grid, p)), sc, share, tex, season(v.pending));
    const cam = [sc.cam.s, sc.cam.ox, sc.cam.oy, sc.w, sc.h].join(), c = st.composed, t = performance.now(), frame = window.__seasonFrame ?? -1;
    const read = g.read(tex);
    chain = chain.then(() => read).then(now => {
      const row = { frame, c, t, fading, share, shown: v.shown?.id, pending: v.pending?.id, same: !!prev && prev.cam === cam, u: st.season.u(), moving: st.season.moving() };
      if (row.same) {
        let most = 0, sum = 0, over2 = 0, over4 = 0, over8 = 0, where = 0;
        const was = prev.data;
        for (let i = 0; i < now.length; i++) {
          if ((i & 3) === 3) continue;
          const d = Math.abs(now[i] - was[i]);
          sum += d; if (d > most) { most = d; where = i >> 2; }
          if (d > 2) over2++; if (d > 4) over4++; if (d > 8) over8++;
        }
        Object.assign(row, { most, mean: sum / (3 * W * H), over2, over4, over8, x: (where % W) / W, y: Math.floor(where / W) / H });
      }
      if (want.has(frame)) pics.set(frame, { w: W, h: H, data: now.slice() });
      prev = { cam, data: now };
      rows.push(row);
    });
  };
  const hook = () => { if (st.gpu && !st.gpu.__season) { st.gpu.__season = true; const send = st.gpu.submit.bind(st.gpu); st.gpu.submit = (...a) => { sample(); return send(...a); }; } };
  return {
    set: o => { wrap(); Object.assign(opt, o); },
    on: frames => { hook(); on = true; prev = null; want = new Set(frames); },
    off: () => { on = false; },
    take: () => rows.splice(0),
    pending: () => chain,
    picture: f => { const p = pics.get(f); if (!p) return null; pics.delete(f); const c = document.createElement('canvas'); c.width = p.w; c.height = p.h; c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(p.data.buffer), p.w, p.h), 0, 0); return c.toDataURL('image/png').split(',')[1]; },
    raw: f => { const p = pics.get(f); if (!p) return null; const png = window.__season.picture(f); let s = ''; const b = p.data; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768)); return { w: p.w, h: p.h, raw: btoa(s), png }; },
    memory: () => { const m = {}; for (const [k, b] of st.gpu.memory()) m[k] = (m[k] ?? 0) + b / 2 ** 20; return m; },
  };
})();
`;

/** One frame of the page: the camera at (x, y) squares at `s` css px a square, `event` done first ('month': the world steps a month), then the page's frame. */
function frameIn(page, pose, event, f) {
  return page.evaluate(({ pose, event, f, dt }) => {
    const e = window.__ew, cv = document.getElementById('cv');
    window.__seasonFrame = f;
    if (event === 'month') e.live.step(1);
    e.map.st.cam = { s: pose.s, ox: cv.clientWidth / 2 - pose.x * pose.s, oy: cv.clientHeight / 2 - pose.y * pose.s };
    e.map.st.fitted = false; e.map.invalidate();
    window.__gest.step(dt);
    const r = e.reads();
    return { settled: r.settled, unsettled: r.unsettled, composed: r.composed, fading: r.fading, share: r.fadeShare, soft: r.softPx, uncovered: r.uncoveredPx, plateMp: r.sums.plateMp, composeMs: r.sums.composeMs, composes: r.sums.composes, drawCalls: r.sums.drawCalls, jobs: r.sums.jobs.reduce((a, b) => a + b, 0), year: e.world.meta.frames[0].year, ver: [e.map.st.versions.shown?.id ?? null, e.map.st.versions.pending?.id ?? null], epoch: e.between.epoch, turns: e.map.st.season.turns };
  }, { pose, event, f, dt: 1000 / FPS });
}

/** Step frames at `pose` until the map has stood settled 3 frames, or `most` ms of real time. */
async function settleAt(page, pose, most = 600000) {
  const t0 = Date.now();
  let calm = 0, r = null;
  while (Date.now() - t0 < most) {
    r = await frameIn(page, pose, null, -1);
    calm = r.settled && !r.fading ? calm + 1 : 0;
    if (calm >= 3) return Date.now() - t0;
    await sleep(REAL_MS);
  }
  throw new Error(`not settled in ${most / 1000} s: ${r?.unsettled}`);
}

const at = worlds(`season-${WORLD.run.join('').replace(/[^0-9a-z]+/g, '')}`, WORLD, [WORLD.at])[WORLD.at];
P.site('site-season');
{
  const { readFileSync } = await import('node:fs');
  const file = join(P.OUT, 'site-season', 'index.html'), html = readFileSync(file, 'utf8'), end = html.lastIndexOf(P.SCRIPT_END);
  writeFileSync(file, html.slice(0, end) + SAMPLER + html.slice(end));
}
const { server, url } = await P.serve(), browser = await P.launch();
const page = await P.open(browser, url, 'site-season', at, { px, scale: +(flags.scale ?? 1), init: CLOCK + STEPPER, months: 0 });
const info = await page.evaluate(() => ({ cellM: window.__ew.world.meta.cell_m, w: window.__ew.world.meta.w, h: window.__ew.world.meta.h, renderer: window.__ew.map.st.gpu?.back?.gl?.getParameter(window.__ew.map.st.gpu.back.gl.RENDERER) }));
say('world', at, info);
const centre = flags.at ? flags.at.split(',').map(Number) : [info.w / 2, info.h / 2];
await page.evaluate(() => window.__gest.on());

const doc = { world: { ...WORLD, file: at }, info, frames, options: {}, fades };
/** Open the saved world again, play it one month (September), set option `opt` and settle the view at `pose`; the ms it took to settle.
 * The one rule of the world's date: the tools' `look` hold stands from the page's first frame and a world opened keeps it
 * (gear-hold.ts `clear`), so a world opened stands at its saved date until `monthOn` steps it. This never touches the hold;
 * it waits for the new world and its ground, and fails if the world does not stand at its date. */
async function fresh(pose, opt) {
  await page.evaluate(u => { window.__ewWas = window.__ew.world; return window.__ew.open(u); }, `${url}/${at}`);
  const t0 = Date.now();
  for (;;) {
    await frameIn(page, pose, null, -1);
    const s = await page.evaluate(() => {
      const e = window.__ew, msg = document.getElementById('msg');
      if (msg && !msg.hidden && /^(Not a saved world|A saved|The world (was refused|stopped))/.test(msg.textContent)) return { refused: msg.textContent };
      const fresh = !!e.world && e.world !== window.__ewWas;
      return { ok: fresh && !!e.land && !!e.land.tiles.rock, fresh, land: !!e.land?.tiles.rock, year: e.world?.meta.frames[0].year, why: e.holds.why() };
    });
    if (s.refused) throw new Error(`the page refused the world (a page built of another commit? run npm run wasm and npm run build): ${s.refused}`);
    if (s.ok) break;
    if (Date.now() - t0 > OPEN_MOST_MS) throw new Error(`the world did not open in ${OPEN_MOST_MS / 1000} s: ${JSON.stringify(s)}`);
    await sleep(REAL_MS);
  }
  const year = await page.evaluate(() => window.__ew.world.meta.frames[0].year);
  say(`world opened again at year ${year.toFixed(3)}`);
  if (Math.abs(year - WORLD.at) > DATE_SLACK_Y) throw new Error(`the world opened again at year ${year.toFixed(3)}, not at its saved ${WORLD.at.toFixed(3)}: the look hold did not stand`);
  await page.evaluate(o => window.__season.set(o), opt);
  return monthOn(pose);
}

/** Step the world a month at `pose`, wait until its frame has come, then settle the view; the ms it took to settle. */
async function monthOn(pose) {
  const was = (await frameIn(page, pose, 'month', -1)).year;
  for (let k = 0; ; k++) {
    if ((await frameIn(page, pose, null, -1)).year > was + 0.5 / 12) break;
    if (k > 20000) throw new Error(`the month did not come: the world stands at year ${was.toFixed(3)}`);
    await sleep(REAL_MS);
  }
  for (let k = 0; k < 30; k++) await frameIn(page, pose, null, -1);
  return settleAt(page, pose, 900000);
}

/** The plates at `pose`, settled, drawn again and read back: the PNG written as `file`, and the raw bytes (RGBA, rows top first). */
let stillFrame = 100000;
async function still(pose, file) {
  for (let k = 0; k < 30; k++) await frameIn(page, pose, null, -1);
  const ms = await settleAt(page, pose, 900000), f = stillFrame++;
  for (let k = 0; k < 2400 && await page.evaluate(() => window.__ew.map.st.season.moving()); k++) await frameIn(page, pose, null, -1);
  await page.evaluate(f => window.__season.on([f]), f);
  await frameIn(page, { ...pose, x: pose.x + 1e-9 }, null, f);
  await frameIn(page, pose, null, f);
  for (let k = 0; k < 3; k++) await frameIn(page, pose, null, -1);
  await page.evaluate(() => window.__season.pending());
  const got = await page.evaluate(f => { window.__season.off(); return window.__season.raw(f); }, f);
  const year = await page.evaluate(() => window.__ew.world.meta.frames[0].year);
  say(`still ${file} (year ${year.toFixed(3)}): settled in ${(ms / 1000).toFixed(0)} s${got ? '' : ', NO PICTURE'}`);
  const table = await page.evaluate(p => {
    const st = window.__ew.map.st, s = st.season, v = st.versions.shown, end = s.end, i = Math.floor(p.y) * (end?.w ?? 0) + Math.floor(p.x);
    const shot = v && st.layer ? st.layer.shot(v.cover) : null, r = a => Array.from(a).map(x => +x.toFixed(4));
    const kinds = [];
    for (let t = 0; end && t < end.K; t++) {
      const at = i * end.K + t; if (end.label[at] < 0) continue;
      const col = shot ? Array.from({ length: shot.K }, (_, c) => c).find(c => shot.label[i * shot.K + c] === end.label[at]) : -1;
      kinds.push({ label: end.label[at], end: r(end.rgb.slice(3 * at, 3 * at + 3)), start: r(s.start.slice(3 * at, 3 * at + 3)), version: col >= 0 ? r(shot.rgb.slice(3 * (i * shot.K + col), 3 * (i * shot.K + col) + 3)) : null, stood: r(end.stood.slice(3 * at, 3 * at + 3)), versionStood: col >= 0 ? r(shot.stood.slice(3 * (i * shot.K + col), 3 * (i * shot.K + col) + 3)) : null });
    }
    return { u: s.u(), ice: r(s.ice.slice(3 * i, 3 * i + 3)), temp: r(s.temp.slice(3 * i, 3 * i + 3)), melt: s.melt, version: v && { id: v.id, epoch: v.epoch, cover: v.cover }, season: window.__ew.between.season, kinds };
  }, { x: pose.x, y: pose.y });
  table.fail = await page.evaluate(() => {
    const st = window.__ew.map.st, e = st.season.end, v = st.versions.shown, shot = v && st.layer ? st.layer.shot(v.cover) : null, out = [];
    if (!e || !shot) return out;
    for (let i = 0; i < e.w * e.h; i++) for (let t = 0; t < e.K; t++) {
      const a = i * e.K + t, l = e.label[a]; if (l < 0) continue;
      const c = Array.from({ length: shot.K }, (_, k) => k).find(k => shot.label[i * shot.K + k] === l); if (c === undefined) continue;
      const b = i * shot.K + c;
      if (e.left[a] > shot.drew[b]) out.push([i, l, +e.left[a].toFixed(3), +shot.drew[b].toFixed(3), +shot.left[b].toFixed(3)]);
    }
    return out;
  });
  writeFileSync(join(out, file.replace('.png', '.json')), JSON.stringify(table, null, 1));
  if (!got) return null;
  writeFileSync(join(out, file), Buffer.from(got.png, 'base64'));
  return { w: got.w, h: got.h, data: Buffer.from(got.raw, 'base64') };
}

/** The place of most change over the months in the far pictures `pics` (the mean change of a window `WINDOW_PX` across), in squares; the far view stood at `c` at `mpp`. */
function placeOf(pics, c, mpp) {
  const { w, h } = pics[0], change = new Float32Array(w * h);
  for (let k = 1; k < pics.length; k++) for (let i = 0; i < w * h; i++) for (let q = 0; q < 3; q++) change[i] += Math.abs(pics[k].data[4 * i + q] - pics[k - 1].data[4 * i + q]);
  const half = 12; let best = -1, at = [w / 2, h / 2];
  for (let y = half; y < h - half; y += 4) for (let x = half; x < w - half; x += 4) {
    let sum = 0;
    for (let j = -half; j <= half; j += 2) for (let i = -half; i <= half; i += 2) sum += change[(y + j) * w + x + i];
    if (sum > best) { best = sum; at = [x, y]; }
  }
  return [c[0] + ((at[0] - w / 2) * mpp) / info.cellM, c[1] + ((at[1] - h / 2) * mpp) / info.cellM];
}

let place = centre;
// `--stills N`: the settled pictures of each view in each of N months from September (a version a month, shown at once): what the plates of each month
// show, the pictures the options' blends are made of (season-look.py). The first view is the far one, at the island's middle: the place of most change in it
// is where the nearer views look (unless `--at`).
if (flags.stills) {
  const [far, ...near] = views, farPose = { x: centre[0], y: centre[1], s: info.cellM / far }, farPics = [];
  for (let m = 0; m < +flags.stills; m++) {
    if (m === 0) await fresh(farPose, {}); else await monthOn(farPose);
    farPics.push(await still(farPose, `still_m${m}_${far}.png`));
  }
  if (flags.forest) {
    // The square whose kinds that stand over 4 m hold the most crown cover (the plates' own table), centred.
    place = await page.evaluate(() => {
      const e = window.__ew.map.st.season.end; let best = -1, at = [0, 0];
      for (let i = 0; i < e.w * e.h; i++) { let c = 0; for (let t = 0; t < e.K; t++) { const a = i * e.K + t; if (e.label[a] >= 0 && e.stood[4 * a] > 4) c += e.stood[4 * a + 1]; } if (c > best) { best = c; at = [(i % e.w) + 0.5, Math.floor(i / e.w) + 0.5]; } }
      return at;
    });
  } else if (!flags.at) place = placeOf(farPics.filter(Boolean), centre, far);
  say('place', place);
  doc.place = place;
  for (let m = 0; m < +flags.stills && near.length; m++) {
    for (const mpp of near) {
      const pose = { x: place[0], y: place[1], s: info.cellM / mpp };
      if (m === 0 && mpp === near[0]) await fresh(pose, {});
      await still(pose, `still_m${m}_${mpp}.png`);
    }
    if (m + 1 < +flags.stills) await monthOn({ x: place[0], y: place[1], s: info.cellM / near[0] });
  }
}
const optViews = (flags.optviews ?? '1').split(',').map(Number);
for (const mpp of flags.options ? optViews : []) for (const option of options) {
  const name = `${option}_${mpp}`, t0 = Date.now(), kind = option.replace('+pan', ''), pan = option.endsWith('+pan') ? panFrame : null;
  const pose = { x: place[0], y: place[1], s: info.cellM / mpp };
  const settleMs = await fresh(pose, { fadeMs: fades[kind], monthly: kind === 'month', gapMs: MONTH_FRAMES * 1000 / FPS });
  const memory0 = await page.evaluate(() => window.__season.memory());
  say(`${name}: settled in ${(settleMs / 1000).toFixed(0)} s, year ${(await page.evaluate(() => window.__ew.world.meta.frames[0].year)).toFixed(3)}; GPU ${Object.values(memory0).reduce((a, b) => a + b, 0).toFixed(0)} MB`);
  await page.evaluate(f => window.__season.on(f), [...pictures]);
  const rows = [];
  let memoryMost = 0;
  for (let f = 0; f < frames; f++) {
    const event = f >= FIRST_MONTH && (f - FIRST_MONTH) % MONTH_FRAMES === 0 ? 'month' : null;
    const moving = pan !== null && f >= pan && f < pan + PAN_FRAMES;
    const p = moving ? { ...pose, x: pose.x + (PAN_PX_S * (f - pan + 1) / FPS) / pose.s } : pan !== null && f >= pan + PAN_FRAMES ? { ...pose, x: pose.x + (PAN_PX_S * PAN_FRAMES / FPS) / pose.s } : pose;
    const r = await frameIn(page, p, event, f);
    rows.push({ f, event, moving, ...r });
    if (f % 240 === 0) {
      const m = await page.evaluate(() => window.__season.memory()), total = Object.values(m).reduce((a, b) => a + b, 0);
      memoryMost = Math.max(memoryMost, total);
      say(`${name} f${f}: year ${r.year.toFixed(3)}, fading ${r.fading} ${r.share.toFixed(2)}, plates ${r.plateMp.toFixed(2)} MP, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    }
    await sleep(REAL_MS);
  }
  await page.evaluate(() => window.__season.pending());
  for (let k = 0; k < 10; k++) await frameIn(page, pose, null, -1);
  const samples = await page.evaluate(() => { window.__season.off(); return window.__season.take(); });
  for (const f of pictures) {
    const b64 = await page.evaluate(f => window.__season.picture(f), f);
    if (b64) writeFileSync(join(out, `${name}_f${String(f).padStart(4, '0')}.png`), Buffer.from(b64, 'base64'));
  }
  const memory = await page.evaluate(() => window.__season.memory());
  doc.options[name] = { option, mpp, fadeMs: fades[kind], memory0, memory, memoryMost, rows, samples, summary: summary(rows, samples), seconds: (Date.now() - t0) / 1000 };
  say(`${name}: ${JSON.stringify(doc.options[name].summary)}`);
  writeFileSync(join(out, 'season.json'), JSON.stringify(doc));
}
say('carry', JSON.stringify(await page.evaluate(() => window.__carry)));
say('errors', page.errors.slice(0, 10));
await browser.close(); server.close();

/** What a run says: the most a pixel changed in one frame at a still camera and how many frames had pixels over 2 and 4 (of 255); the whole change (the sum of the
 * frames' mean change) and the seconds from 10 % to 90 % of it; the plates drawn (MP) and the page thread's compose ms. */
function summary(rows, samples) {
  const still = samples.filter(s => s.same && s.frame >= 0), total = still.reduce((n, s) => n + s.mean, 0);
  let acc = 0, t10 = null, t90 = null;
  for (const s of still) { acc += s.mean; if (t10 === null && acc >= 0.1 * total) t10 = s.frame; if (t90 === null && acc >= 0.9 * total) t90 = s.frame; }
  const last = rows[rows.length - 1], first = rows[0];
  return {
    composed: still.length, mostStep: Math.max(0, ...still.map(s => s.most)), framesOver2: still.filter(s => s.over2 > 0).length, framesOver4: still.filter(s => s.over4 > 0).length,
    pxOver4: still.reduce((n, s) => n + s.over4, 0), meanStepMost: Math.max(0, ...still.map(s => s.mean)), totalChange: +total.toFixed(2),
    spreadS: t10 !== null && t90 !== null ? +((t90 - t10) / FPS).toFixed(1) : null, from10: t10, to90: t90,
    fadingFrames: rows.filter(r => r.fading).length, plateMp: +(last.plateMp - first.plateMp).toFixed(2), composeMs: +(last.composeMs - first.composeMs).toFixed(0), composes: last.composes - first.composes,
    softFrames: rows.filter(r => r.soft[2] + r.soft[3] > 0).length,
  };
}
