// `gesture OUT`: the scripted gestures of the plates (web/test/plate-scripts.mjs) played on the real page in the headless
// browser, as the owner's finger would play them, with the page's clock held and its animation frames given by the tool
// one at a time (`STEPPER`), so the pace of the card here changes how many jobs land, never what the frames show. Each frame
// the tool reads what the map says (`reads`, page.mjs `HOOKS`: the cover, the counters), and every tenth frame it takes a
// picture of the map with the open sea painted magenta (`seaTo`) and counts the magenta pixels inside the world: where
// the screen shows no plate, the sea shows. It writes `gesture.json` (per frame), a contact sheet for each script and a
// table of the softness. Pass: no uncovered pixel in any frame, no magenta in any picture.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import * as P from './page.mjs';
import { CLOCK } from './clock.mjs';
import { sheet } from './lab.mjs';
import { scenarios, FPS, WORLD_CHANGE_AT } from '../test/plate-scripts.mjs';

/** A picture is taken of every this many frames, and of the last. */
const SHOT_EVERY = 10;
/** The longest a view is given to settle, ms of real time: at the start of a script (the first picture of a page waits for its
 * programs, 1.5 min here), and after its last frame. */
export const WARM_MOST_MS = 300000, SETTLE_MOST_MS = 120000;
/** The real time between two frames the tool gives, ms: the card works meanwhile (the jobs land by the frames, not by this). */
const REAL_MS = 30;
/** Frames the map must stand settled to count as settled (a job lands a frame after the last was sent). */
const CALM_FRAMES = 3;
/** A pixel is magenta when red and blue are above and green below these (of 255). */
const MAGENTA = { high: 200, low: 60 };
/** Where the field is at rest, the most a small pixel of the plates may change between two composed frames at a still camera (of 255); where it moves, the bound is the field's rate (frame-check.mjs `pop`). */
const POP_MOST = 4;
/** The edge of the world, as a share of its width, left out of the magenta count: the map fades into the sea's colour towards it. */
const EDGE_SHARE = 0.06;
/** A picture's sheet holds this many columns. */
const SHEET_COLS = 7;
/** The most pictures on a contact sheet (a longer script shows every few-th: a canvas has a size the page can hold). */
const SHEET_MAX = 42;
/** The page's window is this wide and high, css px (a script's map is a phone's, either way up, in it). */
const WINDOW = 1000;
/** The share of the screen below this is none (rounding of areas). */
const NO_SHARE = 1e-6;
/** The scripts the tool plays: those of a map that is not a globe, with no lost context (the page's own GPU stays). */
const kept = sc => sc.globe !== true && !Object.values(sc.events ?? {}).includes('lost');

/** The page's clock, put in the page before its own: the held clock (clock.mjs) and `requestAnimationFrame` that keeps the frames
 * asked for until `__gest.step(ms)` runs them, at the time the held clock stands at. Before `on` the page's frames are the browser's. */
export const STEPPER = `(() => {
  const native = window.requestAnimationFrame.bind(window), nativeCancel = window.cancelAnimationFrame.bind(window);
  // A frame asked for before \`on\` waits in the browser's own queue, which may never run it (a page the browser does not show): \`on\` takes it into the tool's queue, or the page, which asks for a frame only where it has none waiting, would wait for it for ever.
  let queue = [], issued = 0, on = false, now = 0;
  const browser = new Map();
  window.requestAnimationFrame = cb => {
    const handle = ++issued;
    if (on) queue.push([handle, cb]);
    else browser.set(handle, { cb, own: native(t => { browser.delete(handle); cb(t); }) });
    return handle;
  };
  window.cancelAnimationFrame = h => { queue = queue.filter(([i]) => i !== h); if (browser.has(h)) { nativeCancel(browser.get(h).own); browser.delete(h); } };
  window.__gest = {
    on: () => {
      on = true; now = performance.now(); window.__clock.hold(now);
      for (const [handle, { cb, own }] of browser) { nativeCancel(own); queue.push([handle, cb]); }
      browser.clear();
    },
    step: ms => { now += ms; window.__clock.hold(now); const run = queue; queue = []; for (const [, cb] of run) cb(now); return run.length; },
    off: () => { on = false; window.__clock.run(); const run = queue; queue = []; for (const [, cb] of run) window.requestAnimationFrame(cb); },
  };
})();`;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const lengthOf = sc => sc.frames + sc.rest;

/** Size the map to `w` x `h` css px, the page's window holding either way up. */
export async function shape(page, w, h) {
  await page.setViewportSize({ width: WINDOW, height: WINDOW });
  await page.evaluate(({ w, h }) => Object.assign(document.getElementById('map').style, { width: `${w}px`, height: `${h}px` }), { w, h });
  await sleep(200);
}

/** Move the camera to `pose` (squares and css px a square), run one frame of the page (`frame` ms of its clock), and read the map. */
export function frameIn(page, pose, event, dt) {
  return page.evaluate(({ pose, event, dt }) => {
    const e = window.__ew, cv = document.getElementById('cv');
    if (event === 'version') e.live.step(e.seasonMonths());
    e.map.st.cam = { s: pose.s, ox: cv.clientWidth / 2 - pose.cx * pose.s, oy: cv.clientHeight / 2 - pose.cy * pose.s };
    e.map.st.fitted = false; e.map.invalidate();
    window.__gest.step(dt);
    return e.reads();
  }, { pose, event, dt });
}

/** Frames at `pose` until the map has stood settled `CALM_FRAMES` frames in a row, or `mostMs` ms of real time; the frames it took, or -1. */
export async function settleAt(page, pose, mostMs, wait) {
  let calm = 0;
  const t0 = Date.now();
  let last = null;
  for (let i = 0; Date.now() - t0 < mostMs; i++) {
    const r = await frameIn(page, pose, null, 1000 / FPS);
    calm = r.settled ? calm + 1 : 0;
    if (calm >= CALM_FRAMES) return i;
    last = r;
    await sleep(wait);
  }
  console.log(`not settled: ${last?.unsettled.join(', ')}; uncovered ${last?.uncoveredPx}, soft ${last?.softPx}`);
  return -1;
}

/** In a picture of the map (PNG bytes, `scale` px a css px), the pixels of the magenta sea inside the part of it where the world
 * lies (`rect`, css px: x0, y0, x1, y1), less its edge. */
function magentaIn(labPage, png, rect, scale) {
  return labPage.evaluate(async ({ png, rect, scale, high, low }) => {
    const img = new Image(); img.src = `data:image/png;base64,${png}`; await img.decode();
    const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const x0 = Math.max(0, Math.ceil(rect[0] * scale)), y0 = Math.max(0, Math.ceil(rect[1] * scale)), x1 = Math.min(img.width, Math.floor(rect[2] * scale)), y1 = Math.min(img.height, Math.floor(rect[3] * scale));
    if (x1 <= x0 || y1 <= y0) return 0;
    const d = g.getImageData(x0, y0, x1 - x0, y1 - y0).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > high && d[i + 2] > high && d[i + 1] < low) n++;
    return n;
  }, { png: png.toString('base64'), rect, scale, high: MAGENTA.high, low: MAGENTA.low });
}

/** Where the world lies on the screen at `pose`, css px, less `EDGE_SHARE` of its width at each edge. */
function worldRect(pose, size) {
  const ox = pose.w / 2 - pose.cx * pose.s, oy = pose.h / 2 - pose.cy * pose.s, edge = EDGE_SHARE * size * pose.s;
  return [ox + edge, oy + edge, ox + size * pose.s - edge, oy + size * pose.s - edge];
}

/** The no-pop pairs of a frame (frame-check.mjs `pop`): the most a small pixel changed (of 255), the pixels over `POP_MOST`, the pixels over the field's rate bound where the field moved (a pop: the pass rule is zero), the pixels over `POP_MOST` where it was at rest
 * (a pop too), the pairs where a level fell (a plate lost: allowed) and the pairs. */
/** How many pixels of a pair break the no-pop rule: over the rate bound, or over `POP_MOST` where the field is at rest. */
const offBy = x => (x ? x.rateOver + (x.moving ? 0 : x.over) : 0);
const popOf = pops => ({
  popMost: pops.reduce((m, x) => Math.max(m, x.most), 0), popOver: pops.reduce((n, x) => n + x.over, 0), popRate: pops.filter(x => x.moving && !x.fell).reduce((n, x) => n + x.rateOver, 0),
  popRest: pops.filter(x => !x.moving).reduce((n, x) => n + x.over, 0), popFell: pops.filter(x => x.fell).length, pops: pops.length,
});

/** What a frame's reads add to the sums of the one before: the jobs of each kind, the draw calls, the composed frames. */
const added = (a, b) => ({ jobs: a.sums.jobs.map((v, i) => v - b.sums.jobs[i]), drawCalls: a.sums.drawCalls - b.sums.drawCalls, composed: a.composed - b.composed });
const shares = px => { const n = px.reduce((x, y) => x + y, 0) || 1; return px.map(v => v / n); };

/** Play script `sc` on the page: the frames of its move and its rest, then frames at its last pose until the map settles. */
async function playOne(page, labPage, sc, { size, wait, say, dump }) {
  const start = sc.at(0), rows = [], shots = [];
  await shape(page, start.w, start.h);
  const warm = await settleAt(page, start, WARM_MOST_MS, wait);
  say(`${sc.name}: settled at the start after ${warm} frames`);
  if (warm < 0) throw Error(`${sc.name}: initial view did not settle within ${WARM_MOST_MS} ms`);
  // the no-pop measure (frame-check.mjs `pop`) is on from the first settled picture: its own programs are made first, so no sample pays for them inside the gesture
  await page.evaluate(() => { const c = window.__ew.check; c.warm(); c.on(0); c.pop = true; c.takePops(); });
  const year0 = await P.year(page);
  let was = await frameIn(page, start, null, 1000 / FPS), size2 = [start.w, start.h], pose = start;
  let settleFrom0 = null;
  for (let f = 0; ; f++) {
    const scripted = f < lengthOf(sc);
    if (!scripted && Date.now() - (settleFrom0 ??= Date.now()) > SETTLE_MOST_MS) break;
    pose = scripted ? sc.at(Math.min(f, sc.frames)) : pose;
    if (pose.w !== size2[0] || pose.h !== size2[1]) { await shape(page, pose.w, pose.h); size2 = [pose.w, pose.h]; }
    const r = await frameIn(page, pose, scripted ? sc.events?.[f] : null, 1000 / FPS), d = added(r, was);
    if (dump && f === dump.f) writeFileSync(dump.file, JSON.stringify(await page.evaluate(() => window.__ew.field())));
    was = r;
    const soft = shares(r.softPx), phase = !scripted ? 'settle' : f < sc.frames ? 'move' : 'rest';
    const pops = (await page.evaluate(() => window.__ew.check.takePops())).filter(x => x.frames === 1);
    rows.push({ f, phase, composed: d.composed, uncoveredPx: r.uncoveredPx, strays: r.strays, soft, settled: r.settled, jobs: d.jobs, drawCalls: d.drawCalls, ...popOf(pops), popWorst: pops.reduce((w, x) => (offBy(x) > offBy(w) ? x : w), null) });
    if (scripted ? f % SHOT_EVERY === 0 : rows.slice(-CALM_FRAMES).every(x => x.settled)) {
      const box = await page.evaluate(() => { const b = document.getElementById('map').getBoundingClientRect(); return { x: b.left, y: b.top, width: b.width, height: b.height }; });
      const png = await page.screenshot({ clip: box, animations: 'allow' }), magenta = await magentaIn(labPage, png, worldRect(pose, size), 1);
      rows[rows.length - 1].magenta = magenta;
      shots.push({ label: `f${f} ${phase} unc ${r.uncoveredPx} mag ${magenta} 2+ ${(100 * (soft[2] + soft[3])).toFixed(0)}%`, png });
    }
    if (!scripted && rows.slice(-CALM_FRAMES).every(x => x.settled)) break;
    await sleep(wait);
  }
  // a world change in the script: the page has the new season before the next script starts
  if (Object.values(sc.events ?? {}).includes('version')) await page.waitForFunction(y => window.__ew.world.meta.frames[0].year >= y, year0 + 1 / 12 - 1e-6, { timeout: 120000, polling: 100 });
  return { rows, shots };
}

/** The numbers of a played script: cover, softness, composed frames, jobs and the pictures' magenta. */
function summary(sc, rows) {
  const moving = rows.filter(r => r.phase === 'move'), over2 = r => r.soft[2] + r.soft[3], deepest = r => (r.soft[3] > NO_SHARE ? 3 : r.soft[2] > NO_SHARE ? 2 : r.soft[1] > NO_SHARE ? 1 : 0);
  const composedAt = rows.filter(r => r.composed > 0).map(r => r.f);
  const gap = composedAt.slice(1).reduce((most, f, i) => Math.max(most, f - composedAt[i]), 0);
  const settledAt = rows.findIndex(r => r.phase !== 'move' && over2(r) < NO_SHARE);
  const jobs = rows.reduce((n, r) => n.map((v, i) => v + r.jobs[i]), rows[0].jobs.map(() => 0));
  return {
    name: sc.name, frames: rows.length, composed: composedAt.length, worstGapFrames: gap, uncoveredFrames: rows.filter(r => r.uncoveredPx > 0).length, uncoveredPxMost: Math.max(...rows.map(r => r.uncoveredPx)), strayFrames: rows.filter(r => r.strays > 0).length,
    magentaPx: rows.reduce((n, r) => n + (r.magenta ?? 0), 0), pictures: rows.filter(r => r.magenta !== undefined).length,
    worstSoft: Math.max(...rows.map(deepest)), peak2: Math.max(...rows.map(over2)), mean2Moving: moving.reduce((a, r) => a + over2(r), 0) / Math.max(moving.length, 1), frames2: rows.filter(r => over2(r) > NO_SHARE).length,
    framesToUnder2: settledAt < 0 ? null : settledAt - sc.frames, settledAtEnd: rows[rows.length - 1].settled,
    popMost: Math.max(...rows.map(r => r.popMost)), popPairs: rows.reduce((n, r) => n + r.pops, 0), popOver: rows.reduce((n, r) => n + r.popOver, 0), popRate: rows.reduce((n, r) => n + r.popRate, 0), popRest: rows.reduce((n, r) => n + r.popRest, 0), popFell: rows.reduce((n, r) => n + r.popFell, 0),
    jobs, drawCallsPerComposed: composedAt.length ? rows.reduce((n, r) => n + r.drawCalls, 0) / composedAt.length : null,
  };
}

/** The table of the scripts' numbers, a row each. */
function table(results) {
  const pct = x => `${(100 * x).toFixed(1)}%`, head = ['script', 'frames', 'composed', 'worst gap', 'uncovered px', 'magenta px', 'worst soft', 'peak 2+', 'mean 2+ (move)', 'to under 2 soft', 'jobs', 'draws/composed', 'pop pairs', 'pop over rate', 'pop over 4 at rest', 'pop px over 4', 'pop most', 'fell'];
  const rows = results.map(r => [r.name, r.frames, r.composed, r.worstGapFrames, r.uncoveredPxMost, r.magentaPx, r.worstSoft, pct(r.peak2), pct(r.mean2Moving), r.framesToUnder2 ?? '-', r.jobs.reduce((a, b) => a + b, 0), r.drawCallsPerComposed?.toFixed(1) ?? '-', r.popPairs, r.popRate, r.popRest, r.popOver, r.popMost, r.popFell]);
  const wide = head.map((h, i) => Math.max(h.length, ...rows.map(r => String(r[i]).length)));
  return [head, ...rows].map(r => r.map((c, i) => String(c).padEnd(wide[i])).join('  ')).join('\n');
}

/** `gesture OUT [--scripts fling,pinch] [--at X,Y] [--wait MS]` on the world `at` (a saved world under out/look, as `set` opens it), in the
 * tool's server `s` (look.mjs `start`): the scripts of web/test/plate-scripts.mjs, `OUT/gesture.json`, `OUT/sheet_<script>.png`. */
export async function gesture(out, { at, place, flags, say, s }) {
  mkdirSync(out, { recursive: true });
  const t0 = Date.now(), wait = +(flags.wait ?? REAL_MS);
  const page = await P.open(s.browser, s.url, 'site', at, { px: 400, scale: 1, months: 1, init: `${CLOCK}\n${STEPPER}` });
  const meta = await page.evaluate(() => ({ size: window.__ew.world.meta.w, cellM: window.__ew.world.meta.cell_m }));
  const size = meta.size, where = flags.at ? flags.at.split(',').map(Number) : place;
  const close = flags['close-mpp'] === undefined ? null : Number(flags['close-mpp']);
  if (close !== null && (!Number.isFinite(close) || close <= 0)) throw Error('close-mpp must be positive');
  say(`page open; the scripts start at ${where} squares${close === null ? '' : `; closest ${close} m/px`}`);
  await page.evaluate(() => { window.__gest.on(); window.__ew.seaTo([1, 0, 1]); });
  const only = flags.scripts?.split(','), results = [], doc = { world: at, phone: process.argv.includes('--phone'), start: where, closeMpp: close, scripts: {} };
  const scripts = scenarios(size, where).filter(kept).filter(x => !only || only.some(w => x.name.includes(w)));
  for (const original of scripts) {
    // Preserve the phone, durations and fling in screen pixels; only the nearest scale changes.
    const start = original.at(0), cap = close === null ? Infinity : meta.cellM / close;
    const sc = close === null ? original : { ...original, name: `${original.name} (closest ${close} m/px)`, at: f => {
      const p = original.at(f), scale = Math.min(p.s, cap), ratio = p.s / scale;
      return { ...p, s: scale, cx: start.cx + (p.cx - start.cx) * ratio, cy: start.cy + (p.cy - start.cy) * ratio };
    } };
    const t = Date.now(), { rows, shots } = await playOne(page, s.lab, sc, { size, wait, say, dump: flags.dump ? { f: +flags.dump, file: join(out, 'dump.json') } : null }), r = summary(sc, rows);
    results.push(r); doc.scripts[sc.name] = { summary: r, frames: rows };
    writeFileSync(join(out, 'gesture.json'), JSON.stringify(doc));
    if (shots.length) writeFileSync(join(out, `sheet_${sc.name.replace(/[^a-z0-9.]+/gi, '_')}.png`), await sheet(s.lab, shots.filter((_, i) => i % Math.ceil(shots.length / SHEET_MAX) === 0), SHEET_COLS));
    say(`${sc.name}: ${rows.length} frames in ${((Date.now() - t) / 1000).toFixed(0)} s; uncovered ${r.uncoveredPxMost} px, magenta ${r.magentaPx} px in ${r.pictures} pictures; no-pop: ${r.popRate} pixels over the rate bound, ${r.popRest} over ${POP_MOST}/255 at rest (for the record: ${r.popOver} pixels over ${POP_MOST}/255, most ${r.popMost}/255) in ${r.popPairs} frame pairs, ${r.popFell} with a level fallen`);
  }
  doc.pass = results.every(r => r.uncoveredFrames === 0 && r.strayFrames === 0 && r.magentaPx === 0 && r.settledAtEnd && r.popRate === 0 && r.popRest === 0);
  doc.errors = page.errors;
  writeFileSync(join(out, 'gesture.json'), JSON.stringify(doc));
  say(table(results));
  say(`gesture: ${doc.pass ? 'PASS' : 'FAIL'} (zero uncovered, no frame of two months outside a fade, zero magenta, settled at the end, no pop: at a still camera no small pixel changes between composed frames by more than the field's rate allows, or by more than ${POP_MOST}/255 where the field is at rest) in ${((Date.now() - t0) / 1000).toFixed(0)} s, ${page.errors.length} page errors; ${join(out, 'gesture.json')}`);
  await page.evaluate(() => { window.__ew.seaTo(null); window.__gest.off(); });
  return doc.pass;
}
