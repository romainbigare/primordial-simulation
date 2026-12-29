// The map on a real iPhone (LambdaTest's real-device cloud, driven over WebDriver) or, with `--local`, in this machine's
// headless browser: the owner's world is pushed into the page, scripted fingers (synthetic pointer events on the map's
// canvas, the path a finger takes: web/src/map-pointer.ts) pan and pinch it, the page logs every animation frame and
// what the map shows, and the hub takes screenshots meanwhile. It writes the log, a JSON summary, a text report and a
// contact sheet. One session a run, always deleted at the end (it uses paid minutes). `--device NAME` asks for that
// model alone and ends the session at once if the hub gives another, so a run before a change and a run after it are of
// one phone.
//
//   node web/look/device.mjs [--page FILE] [--out DIR] [--scripts load,a,b,c,e,rapid,o,r:island,r:mix,r:M] [--replay LOG.jsonl] [--hold yes] [--from M] [--no-shots yes] [--early yes|no]
//        [--local yes [--owner yes]]
//        [--device "iPhone 16" | --devices "iPhone 15,iPhone 14,iPhone 13"] [--world SNAPSHOT.bin.gz] [--at X,Y]
//        [--settle SECONDS] [--os 18]
//   node web/look/device.mjs --bench crowd [--local yes | --device "iPhone 16"] --out DIR
//   node web/look/device.mjs --analyse DIR [--top Y]
//   node web/look/device.mjs --bench yes|parts --page DIR/index.html --world SNAPSHOT.bin.gz [--minutes M] [--bench-opts '{"n":16,"repeats":5}'] [--out DIR]
//        (the ground-cost bench: the page of `ground-cost/dist.mjs`; it prints the table and writes bench.json)
//
// The shipped page holds no `window.__ew`: the tool puts the picture tool's hooks (page.mjs `HOOKS`) at the end of the
// page's script. With no `--page` it takes the live page's own text (fetched by the phone, so main as deployed); with
// `--page FILE` it pushes that built page (web/dist/index.html) to the phone and runs it from the live site's address,
// so its textures come from the live site; its own ew.wasm (beside it) is pushed too, as the live one may differ. The world is the owner's (docs/workflow.md 4): seed 1, size 32,
// band 20,65, the takers from year 10, year 20.
import { findForest } from './forest.mjs';
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOOKS, SCRIPT_END } from './page.mjs';
import { CHECK } from './frame-check.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
/** WebDriver hub of the real-device cloud; the network proxy adds the account's credentials. */
const HUB = 'https://mobile-hub.lambdatest.com/wd/hub';
/** The live page. The tool starts from it with a tape that does not exist: it asks for the file, finds none and stands still. */
const LIVE = 'https://romainbigare.github.io/primordial-simulation/';
/** Devices asked for in turn (regular expressions of LambdaTest's device names; a pinned one is matched whole); an iPad is never taken. */
const DEVICES = ['iPhone 15', 'iPhone 14', 'iPhone 13'];
/** Characters of base64 a push to the page carries (a multiple of 4: each piece decodes alone). */
const CHUNK = 1 << 20;
/** The whole run, ms, after which the session is ended whatever it does (paid minutes). */
const RUN_MOST_MS = 15 * 60e3;
/** The longest a screen recording runs, s (one script). */
const RECORD_MOST_S = 120;
/** Frames a second of the video's contact sheets, and the frames of a sheet (columns by rows). */
const VIDEO_FPS = 4, SHEET_COLS = 8, SHEET_ROWS = 3;
/** The longest wait for the first picture of the world, ms, and for a view to settle. */
const OPEN_MOST_MS = 300e3, SETTLE_MOST_MS = 60e3;
/** The close view of the scripts, metres a css pixel; their place is found in the world's cells (`findForest`), or given. */
const CLOSE_MPP = 0.05;
/** A pan's stroke covers at most this share of the map's height; the finger lifts and lands again at its start. */
const STROKE_SHARE = 0.7;
/** A pinch's stroke zooms by at most this factor and spreads the fingers over at most this share of the width. */
const PINCH_FACTOR = 8, PINCH_SPREAD = 0.5;
/** The scripts begin this long after they are started, ms (the log is running before the first finger). */
const LEAD_MS = 300;
/** The world plays in every script but `load`: a month passes every this many seconds (the worker's least rate, no share of the card's time), so a month's picture is drawn while the fingers move. */
const PLAY_MONTH_S = 2;
/** Script e's near view, metres a css pixel (one tree), and the strokes of its first pinch. */
const OWNER_NEAR_MPP = 0.02, OWNER_STROKES = 5;
/** The longest the load script runs, ms: the view is set and the page left to settle (`load`). */
const LOAD_MOST_MS = 90e3;
/** The share of the pixels at the sharpest level from which a frame is all sharp. */
const SHARP_SHARE = 0.999;
/** The most a small pixel of the plates may change between two composed frames at a still camera, of 255 (the screen comes into focus, never in a step). */
const POP_MOST = 4;
/** The picture check (frame-check.mjs) looks at every this many composed frames. */
const CHECK_EVERY = 6;
/** A run that stops early ends its script at the first wrong frame or plate, or (a still view) after this many clean checked frames. */
const EARLY_CLEAN = 8;
/** How long after the fingers lift a move of a script the state of the plates is looked at again, ms. */
const LIFT_LATER_MS = 1500;
/** A local run's phone: an iPhone 16 Pro's page in css px and its three screen pixels to a css px. */
const LOCAL_SCREEN = { width: 402, height: 678 }, LOCAL_DPR = 3;
/** The worlds: the owner's (device runs), and the small one of local runs (a card's `ew run` words). */
const OWNER_WORLD = ['--size', '32', '--band', '20,65', '--roster', '--fauna-year', '10', '--years', '20'];
const SMALL_WORLD = ['--size', '12', '--shape', 'one', '--fauna-year', '3', '--years', '6'];
/** A replayed pinch lands its two fingers at least this far apart (css px, the spread the page's gesture takes), and keeps them this far from the screen's edge. */
const REPLAY_LEAST_PX = 8, REPLAY_EDGE_PX = 4;
/** A replayed pinch lands its fingers this share of the width apart when the view zooms out next, and looks this far ahead (ms) to choose how far apart when it zooms in. */
const REPLAY_WIDE = 0.9, REPLAY_AHEAD_MS = 900;
/** The replay's view events further apart than this (ms) are a rest, not a move; a move shorter than `REPLAY_PHASE_MS` joins the one before; a zoom by less than this share is a pan. */
const REPLAY_REST_MS = 1000, REPLAY_PHASE_MS = 500, REPLAY_ZOOM = 0.03;
/** A script of the replay rests this long after the last view event, ms. */
const REPLAY_TAIL_MS = 3000;
/** The verdict: a cell this many levels soft is flat (the map shows a texel of 60 m at 1 m a pixel). */
const FLAT_LEVELS = 5;
/** The verdict: the most share of the screen, time-weighted, two or more levels soft in a phase of each kind (a pinch in, a pinch out, a pan, a rest). */
const SOFT_SHARE_MOST = { in: 0.15, out: 0.02, pan: 0.02, rest: 0 };
/** The verdict: the longest spell (s) two or more levels soft from the fingers' lift, and the time (s) a rest has from its start before its frames are counted. */
const LIFT_SPELL_MOST_S = 0.5;
/** The verdict: the most months the screen may be behind the world at rest. */
const BEHIND_MOST = 1;
/** The share of the screen under which no part of it counts as two or more levels soft. */
const SOFT_EPS = 1e-4;
/** The frame gaps counted, ms. */
const GAPS = [50, 100, 250, 500];

const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log(`[${((Date.now() - T0) / 1000).toFixed(0).padStart(4)} s]`, ...a);
const T0 = Date.now();

function args() {
  const o = {}, a = process.argv.slice(2);
  for (let i = 0; i < a.length; i += 2) o[a[i].replace(/^--/, '')] = a[i + 1];
  return o;
}

// ---------------------------------------------------------------- the browser behind it all

/** The real phone through the hub: `exec` runs a script (the body of a function, `arguments` its args) in the page. */
async function hubBackend(devices, platformVersion, pinned) {
  const call = async (method, path, body, ms = 180e3) => {
    const r = await fetch(HUB + path, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(ms) });
    const text = await r.text();
    let j; try { j = JSON.parse(text); } catch { j = { value: { message: text.slice(0, 300) } }; }
    if (!r.ok || j.value?.error) throw new Error(`${method} ${path}: ${r.status} ${j.value?.error ?? ''} ${String(j.value?.message ?? '').slice(0, 300)}`);
    return j.value;
  };
  let id = null, device = null;
  for (const name of devices) {
    const t0 = Date.now();
    log(`asking for ${name}`);
    try {
      const v = await call('POST', '/session', { capabilities: { alwaysMatch: { platformName: 'ios', browserName: 'Safari', 'appium:deviceName': pinned ? `^${name}$` : name, ...(platformVersion ? { 'appium:platformVersion': platformVersion } : {}), 'lt:options': { isRealMobile: true, build: 'map-check', name: `map-check ${name}`, w3c: true } } } }, 600e3);
      id = v.sessionId; device = v.capabilities;
      log(`session ${id} on ${JSON.stringify({ n: device.deviceName ?? device['appium:deviceName'], v: device.platformVersion })} after ${((Date.now() - t0) / 1000).toFixed(0)} s`);
      const ua = await call('POST', `/session/${id}/execute/sync`, { script: 'return navigator.userAgent', args: [] });
      if (!/iPhone/.test(ua)) { log(`not an iPhone: ${ua}`); await call('DELETE', `/session/${id}`).catch(() => {}); id = null; continue; }
      const model = device.deviceName ?? device['appium:deviceName'];
      if (pinned && model !== pinned) { log(`asked for ${pinned}, the hub gave ${model}: session ended`); await call('DELETE', `/session/${id}`).catch(() => {}); id = null; continue; }
      break;
    } catch (e) { log(`${name}: ${e.message}`); if (id) await call('DELETE', `/session/${id}`).catch(() => {}); id = null; }
  }
  if (!id) throw new Error('no iPhone session');
  return {
    device,
    navigate: url => call('POST', `/session/${id}/url`, { url }),
    exec: (script, a = []) => call('POST', `/session/${id}/execute/sync`, { script, args: a }),
    shot: async () => Buffer.from(await call('GET', `/session/${id}/screenshot`), 'base64'),
    record: { start: () => call('POST', `/session/${id}/appium/start_recording_screen`, { options: { videoType: 'h264', timeLimit: RECORD_MOST_S } }, 30e3), stop: () => call('POST', `/session/${id}/appium/stop_recording_screen`, {}, 120e3) },
    close: () => call('DELETE', `/session/${id}`, null, 60e3).then(() => log('session deleted'), e => log(`DELETE failed: ${e.message}`)),
  };
}

/** The headless browser of this machine (page.mjs `launch`), on a phone-sized screen, served the built page's folder. */
async function localBackend(distDir) {
  const { launch, serve, site } = await import('./page.mjs');
  if (distDir) {
    process.env.LOOK_DIST = distDir;
    const { copyFileSync } = await import('node:fs');
    copyFileSync(join(distDir, 'index.html'), join(site('device'), 'index.html')); // the page without the picture tool's hooks, as shipped
  }
  const { server, url } = distDir ? await serve() : {}, browser = await launch();
  const page = await (await browser.newContext({ viewport: LOCAL_SCREEN, deviceScaleFactor: LOCAL_DPR, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (iPhone; local)' })).newPage();
  return {
    device: { deviceName: 'local headless browser', platformVersion: '' }, site: url && `${url}/device/`,
    navigate: u => page.goto(u, { timeout: 300e3 }),
    exec: (script, a = []) => page.evaluate(([s, x]) => new Function(s).apply(null, x), [script, a]),
    shot: () => page.screenshot(),
    close: async () => { await browser.close(); server?.close(); },
  };
}

// ---------------------------------------------------------------- what runs in the page

/** Installed in the page (stringified): `window.__dev`. `view` sets the camera, `run` plays fingers while it logs every
 * animation frame, `result` returns the log. Fingers are PointerEvents on the map's canvas, sent by a timer from the
 * clock (a thread that is busy sends them late, as a finger's samples wait), the frames logged from `requestAnimationFrame`. */
function lib(findForest) {
  const e = window.__ew, m = e.map, st = m.st, cv = document.getElementById('cv');
  // (A synthetic pointer is no active pointer of the browser: it cannot be captured.)
  cv.setPointerCapture = () => {}; cv.releasePointerCapture = () => {};
  const D = window.__dev = { last: null };
  const rectOf = () => { const r = cv.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
  D.info = () => {
    const gl = document.createElement('canvas').getContext('webgl2'), x = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return { ua: navigator.userAgent, innerW: innerWidth, innerH: innerHeight, dpr: devicePixelRatio, rect: rectOf(), cellM: e.world.meta.cell_m, squares: [st.w, st.h],
      fitS: st.fitScale(), gl: gl ? gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : 'none',
      longtask: typeof PerformanceObserver !== 'undefined' && (PerformanceObserver.supportedEntryTypes || []).includes('longtask') };
  };
  D.findForest = findForest;
  D.view = (x, y, mpp) => {
    const s = e.world.meta.cell_m / mpp;
    st.cam = { s, ox: cv.clientWidth / 2 - x * s, oy: cv.clientHeight / 2 - y * s }; st.fitted = false; m.invalidate();
    return s;
  };
  /** The metres a css pixel at which the zoom asks a level `share` of the way from the depth above to the depth shown (the first of a scan from `from` to near). */
  D.mixMpp = (share, from) => {
    for (let mpp = from; mpp > 0.02; mpp /= 1.005) { const lv = e.levels((st.cellM / mpp) * st.drawnDpr()); if (Math.abs(lv.zoom - (lv.fine - 1) - share) < 0.02) return mpp; }
    return null;
  };
  /** The state of the plates now, as plain data (one JSON line in the log of a script's end): the plan's queue by reason and readiness, the slots by kind (kept, aside, whole or half, due) and version,
   * the versions shown and pending, the frames, the jobs, the ground tiles kept and waiting, and the screen's touch mode with the ground step it gives. */
  D.dump = () => {
    const g = st.grid, tiles = st.land?.tiles, by = {}, tally = {};
    for (const w of st.plan?.queue ?? []) { const k = `${w.why}:${w.held ? 'held' : w.ready ? 'ready' : 'wait'}`; by[k] = (by[k] ?? 0) + 1; }
    for (let i = 0; i < st.store.size; i++) { const sl = st.store.slot(i), k = sl ? `${sl.aside ? 'aside' : 'kept'}${sl.whole ? '' : ' half'}${sl.due ? ' due' : ''} v${sl.version}` : 'empty'; tally[k] = (tally[k] ?? 0) + 1; }
    // The slots by rank (map-plan.ts `plateRank`: -1 the base, then by the levels the screen lacks at the place, none: not wanted, the first to be given up), and those not whole: how many places they stand for, how many are of one place, the rows drawn of the plate in hand, and the rows a plate job holds now.
    const rankOf = e.rankNow(), depthsN = g.top - g.meta.depths[0] + 1, band = r => (r === Infinity ? 'none' : r < 0 ? 'base' : `lack ${depthsN - Math.floor(r / depthsN)}`), bands = {}, half = [], places = new Map();
    for (let i = 0; i < st.store.size; i++) {
      const sl = st.store.slot(i);
      if (!sl) continue;
      const k = `${sl.whole ? 'whole' : 'half'} ${band(rankOf(sl.at))}`; bands[k] = (bands[k] ?? 0) + 1;
      if (!sl.whole) { half.push(sl); const key = `${sl.at.depth}/${sl.at.x}/${sl.at.y}`; places.set(key, (places.get(key) ?? 0) + 1); }
    }
    const halfState = { slots: half.length, places: places.size, most: Math.max(0, ...places.values()), aside: half.filter(sl => sl.aside).length,
      depths: Object.fromEntries([...new Set(half.map(sl => sl.at.depth))].sort((x, y) => x - y).map(d => [d, half.filter(sl => sl.at.depth === d).length])), hand: st.drawing ? { rows: st.drawing.rows, begun: st.drawing.begun } : null,
      unitsRest: st.budget.units('plate', false), unitsMoving: st.budget.units('plate', true) };
    return { touchScreen: matchMedia('(pointer: coarse)').matches, groundStep: g?.groundStep ?? null, depths: g?.meta.depths ?? null, top: g?.top ?? null,
      queue: by, queued: st.plan?.queue.length ?? 0, half: halfState, rank: bands, store: { size: st.store.size, ...st.store.counts() }, slots: tally,
      versions: { shown: st.versions.shown?.id ?? null, current: st.versions.current?.id ?? null, pending: st.versions.pending?.id ?? null },
      frames: st.frames, composed: st.composed, planDue: st.planDue, drawing: !!st.drawing, batch: st.sent?.kinds ?? null, room: Math.round(st.budget.room), settled: m.settled(), unsettled: m.unsettled(),
      tiles: tiles && { kept: tiles.kept.size, free: tiles.free.length, demanded: tiles.demanded.length, queue: tiles.queue.length, making: tiles.making.size, lacking: tiles.lacking(), pinned: tiles.pinned.size, workers: tiles.workers.map(w => ({ ready: w.ready, busy: w.busy })), why: e.groundWhy() } };
  };
  D.state = () => ({ settled: m.settled(), coming: st.land?.tiles?.toCome?.() ?? -1, s: st.cam.s, programs: m.programsMade() });
  /** The result as plain data, made in one place: numbers, strings, booleans, arrays and plain objects; an object met twice (two records sharing one place) is copied twice; what else a field holds (a page's object, a cycle: an object
   * inside itself) is left out and its name told in `dropped`. */
  const plain = x => {
    const inside = new WeakSet(), dropped = [], copy = (v, path) => {
      if (v === null || ['number', 'string', 'boolean'].includes(typeof v)) return v;
      if (typeof v !== 'object' || inside.has(v) || (!Array.isArray(v) && Object.getPrototypeOf(v) !== Object.prototype)) { if (v !== undefined) dropped.push(path); return undefined; }
      inside.add(v);
      const c = Array.isArray(v) ? v.map((w, i) => copy(w, `${path}[${i}]`) ?? null) : Object.fromEntries(Object.entries(v).map(([k, w]) => [k, copy(w, `${path}.${k}`)]));
      inside.delete(v);
      return c;
    };
    const out = copy(x, 'result');
    out.dropped = [...new Set(dropped.map(p => p.replace(/\[\d+\]/g, '[]')))];
    return out;
  };
  D.run = spec => {
    D.last = null;
    const L = { most: [], strays: [], behind: [], gwait: [], wrong: [], mp: [], t: [], s: [], ox: [], oy: [], fx: [], fy: [], fs: [], comp: [], unc: [], soft: [[], [], [], []], set: [], why: [], live: [], unlaid: [], churn: [], jobs: [], fences: [], book: [] };
    const long = [], checks = [], plates = [], pops = [], notCompared = {};
    // The state of the plates (`D.dump`) at the lift of each move of the script and `spec.laterMs` after it: what the plan, the store and the ground held when the fingers left, and what is still wanted later.
    const ends = [], sampleAt = (spec.phases ?? []).filter(ph => ph[3]).flatMap(([name, , to]) => [[name, to, 0], [name, to + spec.laterMs, spec.laterMs]]).sort((x, y) => x[1] - y[1]);
    let wrongNow = 0;
    e.check.on(spec.check); e.check.pop = true; e.check.take(); e.check.takePops(); e.check.takeLevels(); e.check.kept.length = 0; e.check.keptPlates.length = 0;
    try { new PerformanceObserver(list => { for (const x of list.getEntries()) long.push([x.startTime - t0, x.duration]); }).observe({ entryTypes: ['longtask'] }); } catch { /* Safari has none */ }
    const rect = rectOf(), t0 = performance.now(), epoch = Date.now(), months0 = e.between.frames;
    const finger = { x: -1, y: -1, spread: -1 };
    if (spec.view) D.view(...spec.view);
    let active = null, id = 1000 * ((D.runs = (D.runs ?? 0) + 1)), late = 0, due = 0, over = false, sent = 0, read = null, readAt = -1;
    const fire = (type, pid, p, primary) => {
      sent++;
      cv.dispatchEvent(new PointerEvent(type, { pointerId: pid, pointerType: 'touch', isPrimary: primary, clientX: rect.x + p[0], clientY: rect.y + p[1], bubbles: true, cancelable: true, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1 }));
    };
    const fingers = (s, u) => {
      if (s.kind === 'pan') return [[s.from[0] + (s.to[0] - s.from[0]) * u, s.from[1] + (s.to[1] - s.from[1]) * u]];
      const sp = s.spread0 * Math.pow(s.spread1 / s.spread0, u);
      return [[s.cx - sp / 2, s.cy], [s.cx + sp / 2, s.cy]];
    };
    const release = () => { if (active) { active.ids.forEach((pid, i) => fire('pointerup', pid, active.at[i], i === 0)); active = null; } };
    // The replay: the camera's path (`spec.replay.keys`: ms, css px a square, the middle in squares) as two fingers that land at the screen's middle and follow the path from the camera they began at
    // (the gesture sets the camera from where the fingers are against where they were: scale by their spread, the point under their first middle brought to their middle now);
    // a pair that would leave the screen is lifted and lands again.
    const keys = spec.replay?.keys ?? [], { least, edge, wide, aheadMs } = spec.replay ?? {};
    const pathAt = u => {
      const i = Math.max(0, Math.min(keys.findIndex(k => k.t > u) - 1, keys.length - 2)), a = keys[i], b = keys[i + 1], h = b.t - a.t, x = Math.min(Math.max((u - a.t) / h, 0), 1);
      const slope = (k, j, f) => { const p = keys[Math.max(j - 1, 0)], q = keys[Math.min(j + 1, keys.length - 1)]; return (f(q) - f(p)) / ((q.t - p.t) || 1); };
      const hermite = f => (2 * x ** 3 - 3 * x ** 2 + 1) * f(a) + (x ** 3 - 2 * x ** 2 + x) * h * slope(a, i, f) + (-2 * x ** 3 + 3 * x ** 2) * f(b) + (x ** 3 - x ** 2) * h * slope(b, i + 1, f);
      return { s: Math.exp(hermite(k => Math.log(k.s))), x: hermite(k => k.x), y: hermite(k => k.y) };
    };
    let pair = null;
    const replayTick = t => {
      const u = t - spec.replay.from, w = cv.clientWidth, h = cv.clientHeight;
      if (u < 0 || u > spec.replay.span) { release(); pair = null; finger.x = finger.y = finger.spread = -1; return; }
      const goal = pathAt(u);
      const needs = () => {
        const ratio = goal.s / pair.cam0.s, sep = pair.sep0 * ratio;
        return { sep, x: w / 2 - goal.x * goal.s + ((pair.mid0[0] - pair.cam0.ox) / pair.cam0.s) * goal.s, y: h / 2 - goal.y * goal.s + ((pair.mid0[1] - pair.cam0.oy) / pair.cam0.s) * goal.s };
      };
      const fits = n => n.sep >= 2 * least && n.x - n.sep / 2 >= edge && n.x + n.sep / 2 <= w - edge && n.y >= edge && n.y <= h - edge;
      if (!pair || !fits(needs())) {
        release();
        const ahead = pathAt(Math.min(u + aheadMs, spec.replay.span)), sep0 = ahead.s > goal.s ? Math.max(wide * w * goal.s / ahead.s, 2 * least) : wide * w;
        pair = { cam0: { ...st.cam }, mid0: [w / 2, h / 2], sep0 };
        const base = [[w / 2 - sep0 / 2, h / 2], [w / 2 + sep0 / 2, h / 2]];
        active = { s: pair, ids: base.map(() => id++), at: base };
        base.forEach((p, i) => fire('pointerdown', active.ids[i], p, i === 0));
        base.forEach((p, i) => fire('pointermove', active.ids[i], p, i === 0));
      }
      const n = needs(), at = [[n.x - n.sep / 2, n.y], [n.x + n.sep / 2, n.y]];
      active.at = at; at.forEach((p, i) => fire('pointermove', active.ids[i], p, i === 0));
      finger.x = n.x; finger.y = n.y; finger.spread = n.sep;
    };
    const tick = () => {
      const t = performance.now() - t0;
      late = Math.max(late, t - due); due = t + 8;
      if (spec.replay) { replayTick(t); if (t >= spec.ms) { release(); over = true; clearInterval(timer); } return; }
      const s = spec.strokes.find(x => t >= x.t0 && t < x.t1);
      if (active && active.s !== s) release();
      if (!s) { finger.x = finger.y = finger.spread = -1; }
      if (s) {
        const at = fingers(s, (t - s.t0) / (s.t1 - s.t0));
        finger.x = at.reduce((a, p) => a + p[0], 0) / at.length; finger.y = at.reduce((a, p) => a + p[1], 0) / at.length;
        finger.spread = at.length > 1 ? Math.abs(at[1][0] - at[0][0]) : -1;
        if (!active) { active = { s, ids: at.map(() => id++), at }; at.forEach((p, i) => fire('pointerdown', active.ids[i], p, i === 0)); }
        else { active.at = at; at.forEach((p, i) => fire('pointermove', active.ids[i], p, i === 0)); }
      }
      if (t >= spec.ms) { release(); over = true; clearInterval(timer); }
    };
    const frame = ts => {
      if (spec.redraw) m.invalidate();
      const cam = st.cam, composed = e.composed();
      // (What the screen shows changes only when a frame is composed: the cover is read then, not at every animation frame.)
      if (composed !== readAt) { read = e.reads(); readAt = composed; }
      L.t.push(ts - t0); L.s.push(cam.s); L.ox.push(cam.ox); L.oy.push(cam.oy); L.fx.push(finger.x); L.fy.push(finger.y); L.fs.push(finger.spread);
      const px = read.softPx, all = px.reduce((a, b) => a + b, 0) || 1;
      L.most.push(read.softMost); L.behind.push(read.behind); L.gwait.push(read.waitingForGround); L.comp.push(composed); L.unc.push(read.uncoveredPx); px.forEach((v, i) => L.soft[i].push(v / all)); { const why = e.map.unsettled(); L.set.push(why.length ? 0 : 1); L.why.push(why.join('+')); L.live.push(st.live.waiting.join('+')); L.unlaid.push(st.live.waiting.includes('signs laid out') ? e.unlaid() : ''); L.churn.push(e.churn()); }
      while (sampleAt.length && ts - t0 >= sampleAt[0][1]) { const [phase, , after] = sampleAt.shift(); ends.push({ phase, after, t: ts - t0, state: D.dump() }); }
      for (const c of e.check.take()) { checks.push({ ...c, t: c.t - t0 }); wrongNow = c.share; }
      pops.push(...e.check.takePops().map(x => ({ ...x, t: x.t - t0 })));
      { const lv = e.check.takeLevels(); plates.push(...lv.done.map(x => ({ ...x, t: x.t - t0 }))); for (const [k, n] of Object.entries(lv.skipped)) notCompared[k] = (notCompared[k] ?? 0) + n; }
      L.wrong.push(wrongNow); L.strays.push(read.strays); L.mp.push(read.sums.plateMp);
      L.jobs.push(read.sums.jobs.reduce((a, b) => a + b, 0)); L.fences.push(read.sums.fences); L.book.push(e.book());
      if (spec.until && !over && e.map.settled() && e.map.programsMade()) spec.ms = ts - t0;
      if (spec.early && !over && (checks.some(c => c.bad) || plates.some(p => p.bad) || (spec.clean && checks.length >= spec.clean))) spec.ms = Math.min(spec.ms, ts - t0);
      if (over && ts - t0 > spec.ms + 50) { D.last = plain({ L, ends, long, checks, plates, pops, notCompared, size: e.check.size, kept: e.check.kept.splice(0).map(k => ({ ...k, t: k.t - t0 })), keptPlates: e.check.keptPlates.splice(0).map(k => ({ ...k, t: k.t - t0 })), late, slow: st.gpu.slow.splice(0).map(s => ({ ...s, at: s.at - t0 })).filter(s => s.at >= 0), looks: st.gpu.slowLooks.splice(0).map(s => ({ ...s, at: s.at - t0 })).filter(s => s.at >= 0), programs: e.programs().map(p => ({ ...p, at: p.at - t0 })), sent, epoch, ms: spec.ms, months: e.between.frames - months0 }); return; }
      requestAnimationFrame(frame);
    };
    const timer = setInterval(tick, 8);
    requestAnimationFrame(frame);
    return { epoch };
  };
  // The page's viewport painted magenta, to find where it lies in a screenshot (the phone's own bars are in it too).
  D.mark = on => {
    let d = document.getElementById('__mark');
    if (on && !d) { d = document.createElement('div'); d.id = '__mark'; d.style.cssText = 'position:fixed;inset:0;background:#f0f;z-index:2147483647'; document.body.appendChild(d); }
    if (!on && d) d.remove();
  };
  /** The world plays at `rate` months a second (the page's fast gear blends over the time since the last frame, its worker held to that rate), or is held again (null). */
  D.play = rate => {
    if (rate === null) { e.hold(true); e.setGear(0); return; }
    if (rate === 'real') { e.setGear(0); e.hold(false); return; }
    e.setGear(1); e.hold(false); e.live.gear({ rate, fast: false });
  };
  D.warm = () => e.check.warm();
  D.result = () => D.last;
  D.stamp = () => Date.now();
}

// ---------------------------------------------------------------- the scripts

/** The scripts as strokes of fingers (css px of the map, ms from the script's start) and phases to report on. A finger
 * cannot cross more than the screen: a long pan or a large zoom is a chain of strokes, each lifted and put down again. */
function scripts(info, play, restMpp, loadMs, replay) {
  const { w, h } = info.rect, cx = w / 2, cy = h / 2;
  const pans = (t0, ms, px, dir) => {
    const n = Math.ceil(px / (STROKE_SHARE * h)), len = px / n, out = [];
    for (let i = 0; i < n; i++) out.push({ kind: 'pan', t0: t0 + (ms / n) * i, t1: t0 + (ms / n) * (i + 1), from: [cx, cy + dir * len / 2], to: [cx, cy - dir * len / 2] });
    return out;
  };
  /** A pinch between the island and `mpp` m a css px (`strokes`: how many strokes it takes; by default as few as `PINCH_FACTOR` allows). */
  const pinches = (t0, ms, inward, mpp = CLOSE_MPP, strokes = 0) => {
    const r = info.cellM / mpp / info.fitS, n = strokes || Math.ceil(Math.log(r) / Math.log(PINCH_FACTOR)), f = Math.pow(r, 1 / n), wide = PINCH_SPREAD * w, out = [];
    for (let i = 0; i < n; i++) {
      const [a, b] = [t0 + (ms / n) * i, t0 + (ms / n) * (i + 1)];
      out.push(inward ? { kind: 'pinch', t0: a, t1: b, cx, cy, spread0: wide / f, spread1: wide } : { kind: 'pinch', t0: a, t1: b, cx, cy, spread0: wide, spread1: wide / f });
    }
    return out;
  };
  const L = LEAD_MS, ISLAND_MPP = info.cellM / info.fitS;
  // Four fast reversals. A single clock drives every stroke even when a previous view still lacks detail.
  const rapid = () => {
    const strokes = [], phases = [];
    const zoomMs = 850, flingMs = 300, tailMs = 2500, cycles = 4;
    let t = L;
    const add = (kind, ms, steps) => {
      strokes.push(...steps);
      phases.push([kind + phases.length, t, t + ms, 1, kind]);
      t += ms;
    };
    for (let i = 0; i < cycles; i++) {
      add('in', zoomMs, pinches(t, zoomMs, true));
      add('pan', flingMs, pans(t, flingMs, h, i % 2 ? -1 : 1));
      add('out', zoomMs, pinches(t, zoomMs, false));
    }
    phases.push(['rest_end', t, t + tailMs, 0]);
    return { about: 'four island to close pinches, flings and reverse pinches without a pause, then recovery', mpp: ISLAND_MPP, ms: t + tailMs, play, strokes, phases };
  };
  return {
    rapid: rapid(),
    load: { about: 'the view set at the close view and the page left to settle: the log starts with the set and runs to settled (no finger, no screenshot)', mpp: CLOSE_MPP, ms: loadMs, until: true, strokes: [], phases: [] },
    r: { about: `the view still at ${restMpp.toFixed(3)} m/px, settled, then 4 s of rest, composed anew at every frame so the picture check has frames to look at`, mpp: restMpp, ms: L + 4000, play: 0, redraw: true, still: true, strokes: [], phases: [['rest', L, L + 4000, 0]] },
    ...(replay ? { o: { about: `the owner's fingers replayed: the ${replay.keys.length} view events of ${replay.file} (${(replay.span / 1000).toFixed(0)} s), the camera's path as two fingers, the world at real time, then ${REPLAY_TAIL_MS / 1000} s of rest`, view: replay.keys[0], mpp: info.cellM / replay.keys[0].s, ms: L + replay.span + REPLAY_TAIL_MS, play: 'real',
      replay: { keys: replay.keys, from: L, span: replay.span, least: REPLAY_LEAST_PX, edge: REPLAY_EDGE_PX, wide: REPLAY_WIDE, aheadMs: REPLAY_AHEAD_MS }, strokes: [], phases: replay.phases.map(([n, a, b, mv, kind]) => [n, a + L, b + L, mv, kind]) } } : {}),
    a: { about: 'close view, fling pan 1500 css px in 0.5 s, rest 2 s, fling back', mpp: CLOSE_MPP, ms: L + 4000, play,
      strokes: [...pans(L, 500, 1500, 1), ...pans(L + 2500, 500, 1500, -1)],
      phases: [['fling1', L, L + 500, 1, 'pan'], ['rest1', L + 500, L + 2500, 0], ['fling2', L + 2500, L + 3000, 1, 'pan'], ['rest2', L + 3000, L + 4000, 0]] },
    b: { about: 'pinch out from 0.05 m/px to the whole island in 1.5 s, rest 2 s, pinch back in 1.5 s, rest 3 s', mpp: CLOSE_MPP, ms: L + 8000, play,
      strokes: [...pinches(L, 1500, false), ...pinches(L + 3500, 1500, true)],
      phases: [['pinch_out', L, L + 1500, 1, 'out'], ['rest_far', L + 1500, L + 3500, 0], ['pinch_in', L + 3500, L + 5000, 1, 'in'], ['rest_close', L + 5000, L + 8000, 0]] },
    c: { about: 'slow pan at 300 css px/s for 8 s, then 2 s rest', mpp: CLOSE_MPP, ms: L + 10000, play,
      strokes: pans(L, 8000, 2400, 1), phases: [['slow_pan', L, L + 8000, 1, 'pan'], ['rest', L + 8000, L + 10000, 0]] },
    e: { about: `the owner's hands: from the whole island pinch in to ${OWNER_NEAR_MPP} m/px in ${OWNER_STROKES} strokes over 10 s, rest 3 s, pan 4 s, rest 1 s, pinch out to the island 3 s, rest 2 s, pinch in 3 s, rest 3 s`, mpp: ISLAND_MPP, ms: L + 29000, play,
      strokes: [...pinches(L, 10000, true, OWNER_NEAR_MPP, OWNER_STROKES), ...pans(L + 13000, 4000, 1200, 1), ...pinches(L + 18000, 3000, false, OWNER_NEAR_MPP), ...pinches(L + 23000, 3000, true, OWNER_NEAR_MPP)],
      phases: [['pinch_in', L, L + 10000, 1, 'in'], ['rest_close', L + 10000, L + 13000, 0], ['pan', L + 13000, L + 17000, 1, 'pan'], ['rest_pan', L + 17000, L + 18000, 0], ['pinch_out', L + 18000, L + 21000, 1, 'out'], ['rest_far', L + 21000, L + 23000, 0], ['pinch_in2', L + 23000, L + 26000, 1, 'in'], ['rest_end', L + 26000, L + 29000, 0]] },
  };
}

/** The camera's path of a debug log (a path given on the command line, never copied): the `view` events (and the first `state`'s view) as keys, ms from the first, css px a square,
 * the middle in squares; and the phases of the path: a move is a run of keys less than `REPLAY_REST_MS` apart, cut where it turns from zooming in to zooming out; a move shorter than
 * `REPLAY_PHASE_MS` joins the one before; what lies between the moves is a rest. */
function replayOf(file) {
  const events = readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)), views = [];
  for (const ev of events) {
    const v = ev.k === 'view' ? ev : ev.k === 'state' ? ev.view : null;
    if (v?.centre_sq && (!views.length || ev.t > views[views.length - 1].t)) views.push({ t: ev.t, s: v.px_per_sq, x: v.centre_sq[0], y: v.centre_sq[1] });
  }
  if (views.length < 2) throw new Error(`${file} has no view events`);
  const keys = views.map(v => ({ ...v, t: v.t - views[0].t })), span = keys[keys.length - 1].t, moves = [];
  keys.slice(1).forEach((k, i) => {
    const a = keys[i], last = moves[moves.length - 1], joins = last && last.to === a.t, zoom = Math.log(k.s / a.s);
    if (k.t - a.t >= REPLAY_REST_MS) return;
    const kind = Math.abs(zoom) >= REPLAY_ZOOM ? (zoom > 0 ? 'in' : 'out') : joins ? last.kind : 'pan';
    if (joins && (last.kind === kind || k.t - a.t < REPLAY_PHASE_MS || last.to - last.from < REPLAY_PHASE_MS)) { last.to = k.t; if (last.to - last.from < REPLAY_PHASE_MS) last.kind = kind; }
    else moves.push({ kind, from: a.t, to: k.t });
  });
  const phases = [];
  let at = 0;
  moves.forEach((m, i) => {
    if (m.from - at > 0) phases.push([`rest${i}`, at, m.from, 0]);
    phases.push([`${m.kind}${i}`, m.from, m.to, 1, m.kind]);
    at = m.to;
  });
  phases.push(['rest_end', at, span + REPLAY_TAIL_MS, 0]);
  return { keys, span, phases, file };
}

// ---------------------------------------------------------------- the page's start

/** Push `buf` to `window.__push[name]` in pieces of `CHUNK` base64 characters. */
async function push(be, name, buf) {
  const b64 = buf.toString('base64');
  await be.exec('window.__push = window.__push || {}; window.__push[arguments[0]] = [];', [name]);
  for (let i = 0; i < b64.length; i += CHUNK) await be.exec('window.__push[arguments[0]].push(arguments[1]);', [name, b64.slice(i, i + CHUNK)]);
}

/** In the page, the bytes pushed as `name`, from the pieces of base64. */
const BYTES = `const bytes = name => window.__push[name].map(s => Uint8Array.from(atob(s), c => c.charCodeAt(0)));`;

/** A blob of the pushed bytes in the page, its URL. */
const BLOB_SCRIPT = `${BYTES} const parts = bytes(arguments[0]); window.__push[arguments[0]] = null;
  return URL.createObjectURL(new Blob(parts, { type: arguments[1] }));`;

/** Wait until the page stands on the world; throws, with what the page says, where it has no hooks in time. */
async function waitOpen(be) {
  const t0 = Date.now();
  for (;;) {
    const v = await be.exec(OPENED);
    if (v.ew && v.world && v.tiles && !v.up) return v;
    if (!v.ew && Date.now() - t0 > NO_HOOKS_MS) throw new Error(`the page has no hooks: ${JSON.stringify(await be.exec(DIAGNOSE))}`);
    if (Date.now() - t0 > OPEN_MOST_MS) throw new Error(`the world did not open: ${JSON.stringify(v)} ${JSON.stringify(await be.exec(DIAGNOSE))}`);
    await sleep(2000);
  }
}

async function waitFor(be, what, script, ok, most) {
  const t0 = Date.now();
  for (;;) {
    const v = await be.exec(script);
    if (ok(v)) return v;
    if (Date.now() - t0 > most) throw new Error(`${what}: not within ${most / 1000} s (${JSON.stringify(v)})`);
    await sleep(2000);
  }
}

/** What to say about a page that does not come up. */
const DIAGNOSE = `return { err: window.__bootError, errs: window.__errs, ready: document.readyState, ew: typeof window.__ew, title: document.title, url: location.href, body: document.body ? document.body.innerText.slice(0, 300) : null, scripts: document.scripts.length };`;

/** Wait for the page to expose its hooks within `NO_HOOKS_MS`, then for the world within `OPEN_MOST_MS`. */
const NO_HOOKS_MS = 75e3;

const OPENED = `const e = window.__ew, msg = document.getElementById('msg');
  return e ? { ew: 1, up: e.booting(), world: !!e.world, tiles: !!(e.land && e.land.tiles && e.land.tiles.rock), msg: msg && !msg.hidden ? msg.textContent.slice(0, 200) : '' } : { ew: 0 };`;

// ---------------------------------------------------------------- measuring

/** Frame statistics of the frames of log `L` in the time ranges `ranges` (each [a, b) ms; the gaps are within a range). */
function stats(L, ranges) {
  const parts = ranges.map(([a, b]) => L.t.map((t, i) => i).filter(i => L.t[i] >= a && L.t[i] < b)), idx = parts.flat();
  const ms = ranges.reduce((n, [a, b]) => n + b - a, 0), at = f => idx.map(i => L[f][i]);
  const gaps = parts.flatMap(p => p.slice(1).map((i, j) => L.t[i] - L.t[p[j]]));
  // (A frame is composed where the map's count of composed frames moved since the animation frame before.)
  const composedAt = parts.map(p => p.filter((i, j) => j > 0 && L.comp[i] !== L.comp[p[j - 1]])), composedGaps = composedAt.flatMap(c => c.slice(1).map((i, j) => L.t[i] - L.t[c[j]]));
  /** The most common non-empty name of `v` and the share of the frames it holds, e.g. `job in flight 94%`. */
  const mostOf = v => { const by = new Map(); v.filter(Boolean).forEach(n => by.set(n, (by.get(n) ?? 0) + 1)); const [name, n] = [...by].sort((a, b) => b[1] - a[1])[0] ?? ['', 0]; return name ? `${name} ${Math.round((100 * n) / v.length)}%` : ''; };
  const mean = v => (v.length ? v.reduce((x, y) => x + y, 0) / v.length : 0), share = v => (v.length ? v.filter(Boolean).length / v.length : 0);
  const unc = at('unc'), seconds = ms / 1000, delta = f => parts.reduce((n, p) => n + (p.length ? L[f][p[p.length - 1]] - L[f][p[0]] : 0), 0);
  return {
    ms, frames: idx.length, fps: idx.length / seconds, worstGapMs: Math.max(0, ...gaps),
    over: Object.fromEntries(GAPS.map(g => [`gap>${g}`, gaps.filter(x => x > g).length])),
    composedFrames: composedAt.reduce((n, c) => n + c.length, 0), composedFps: composedAt.reduce((n, c) => n + c.length, 0) / seconds, worstComposedGapMs: Math.max(0, ...composedGaps),
    framesUncovered: unc.filter(x => x > 0).length, uncoveredPxMost: Math.max(0, ...unc),
    softShare: L.soft.map(col => mean(idx.map(i => col[i]))), settledShare: share(at('set')), unsettledBy: mostOf(at('why')), liveWaitsFor: mostOf(at('live')), signsNotLaid: mostOf(at('unlaid')), herdsChanged: mostOf(at('churn')),
    jobsPerS: delta('jobs') / seconds, fencesPerFrame: idx.length ? delta('fences') / idx.length : 0,
  };
}

/** Where the page's viewport lies in the calibration screenshot (px): the box of its magenta pixels. */
function viewportIn(file) {
  const { w, h } = pngSize(readFileSync(file)), raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 30 });
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = 3 * (y * w + x);
    if (raw[i] > 235 && raw[i + 1] < 25 && raw[i + 2] > 235) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) throw new Error('no magenta in the calibration screenshot');
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

const pngSize = b => ({ w: b.readUInt32BE(16), h: b.readUInt32BE(20) });

// ---------------------------------------------------------------- the run

// Read or make the world before the paid clock starts. The standalone sprite bench needs none of it.
function worldInputs(o, out, pageFile) {
  let snap = o.world && resolve(o.world);
  if (!snap) {
    const dir = join(out, 'world'), ew = process.env.EW ?? join(process.env.CARGO_TARGET_DIR ?? join(ROOT, 'target'), 'fast/ew');
    if (!existsSync(dir) || !readdirSync(dir).some(f => /^snap_.*\.bin\.gz$/.test(f))) {
      mkdirSync(dir, { recursive: true });
      log(`making the world with ${ew}`);
      execFileSync(ew, ['run', '--seed', '1', ...(o.local === 'yes' && o.owner !== 'yes' ? SMALL_WORLD : OWNER_WORLD), '--out', dir], { stdio: ['ignore', 'ignore', 'inherit'] });
    }
    snap = join(dir, readdirSync(dir).filter(f => /^snap_.*\.bin\.gz$/.test(f)).sort().pop());
  }
  const worldBytes = readFileSync(snap), pageBytes = pageFile && readFileSync(pageFile), wasmBytes = pageFile && readFileSync(join(dirname(pageFile), 'ew.wasm'));
  log(`world ${snap} ${(worldBytes.length / 1e6).toFixed(2)} MB${pageFile ? `, page ${pageFile} ${(pageBytes.length / 1e6).toFixed(2)} MB` : ', live page'}`);
  return { snap, worldBytes, pageBytes, wasmBytes };
}

async function main() {
  const o = args(), out = resolve(o.out ?? o.analyse ?? join(process.cwd(), 'device-out'));
  if (o.analyse) { // the sea shares, the sheet and the report again from a run's files (`--top Y`: where the viewport begins in the screenshots, px, if the run had no calibration)
    const summary = JSON.parse(readFileSync(join(resolve(o.analyse), 'summary.json'), 'utf8'));
    if (o.top) summary.viewport = { x: 0, y: +o.top, w: summary.shots[0].size.w, h: Math.round(summary.info.rect.h * summary.shots[0].size.w / summary.info.innerW) };
    return analyse(out, summary);
  }
  mkdirSync(join(out, 'shots'), { recursive: true });
  const pageFile = o.page ? resolve(o.page) : null, which = (o.scripts ?? 'a,b,c').split(',').sort((a, b) => (b === 'load') - (a === 'load')), wantShots = o['no-shots'] !== 'yes';
  const replay = o.replay ? replayOf(resolve(o.replay)) : null;
  if (which.some(k => k.split(':')[0] === 'o') && !(replay && o.world)) throw new Error('script o needs --replay LOG.jsonl and --world its world (the log\'s worlds/start.bin.gz)');
  const distDir = pageFile ? dirname(pageFile) : join(ROOT, 'web/dist');

  const crowd = o.bench === 'crowd' ? await import('./device-crowd.mjs') : null;
  const crowdPage = crowd && await crowd.bundle();
  const { snap, worldBytes, pageBytes, wasmBytes } = crowd ? {} : worldInputs(o, out, pageFile);
  const be = o.local === 'yes' ? await localBackend(crowd ? null : distDir) : await hubBackend(o.device ? [o.device] : o.devices ? o.devices.split(',') : DEVICES, o.os, o.device);
  const base = be.site ?? LIVE, deadline = setTimeout(async () => { log('run time is up: ending the session'); await be.close(); process.exit(2); }, o.minutes ? +o.minutes * 60e3 : RUN_MOST_MS);
  const onSignal = async () => { await be.close(); process.exit(130); };
  process.on('SIGINT', onSignal); process.on('SIGTERM', onSignal);
  const summary = { when: new Date().toISOString(), mode: pageFile ? `page ${pageFile}` : 'live page, as deployed', device: be.device, snapshot: snap, scripts: {} };
  let failure = null;
  try {
    if (crowd) {
      await be.navigate('about:blank');
      await push(be, 'crowd', crowdPage);
      await be.exec(`${BYTES} new Blob(bytes('crowd')).text().then(html => {
        document.open(); document.write(html); document.close();
      }); return 1;`);
      await crowd.measure(be, out, waitFor);
      return;
    }
    // 1. the live page with no world to make (it would grow one of its own on the phone), to replace by the page to run
    await be.navigate(`${base}index.html?f=none`);
    // (On its first load it loads itself once more, to be isolated: web/src/isolated.ts. It says it has no world once it stays.)
    await waitFor(be, 'the live page stays', `const m = document.getElementById('msg'); return m && !m.hidden && m.textContent`, v => /^Drop a/.test(v || ''), OPEN_MOST_MS);
    const ua = await be.exec('return navigator.userAgent');
    summary.ua = ua; log(`page open on ${ua}`);
    if (o.local !== 'yes' && !/iPhone/.test(ua)) throw new Error(`not an iPhone: ${ua}`);

    // 2. the world as a blob; the page to run, with the picture tool's hooks, from the live site's address
    await push(be, 'world', worldBytes);
    const blob = await be.exec(BLOB_SCRIPT, ['world', 'application/gzip']);
    log(`world pushed (${blob})`);
    const hookText = HOOKS, end = SCRIPT_END;
    let wasmUrl = null; // a pushed page runs with its own ew.wasm, not the live site's (the two may differ)
    if (pageFile) {
      await push(be, 'page', pageBytes);
      await push(be, 'wasm', wasmBytes);
      wasmUrl = await be.exec(BLOB_SCRIPT, ['wasm', 'application/wasm']);
      log('page and its ew.wasm pushed');
    }
    const boot = `${BYTES} const [blob, base, hookText, end, fromPush, wasmUrl] = arguments;
      (fromPush ? new Blob(bytes('page')).text() : fetch(base + 'index.html').then(r => r.text())).then(text => {
        const at = text.lastIndexOf(end);
        if (at < 0) throw new Error('no script end in the page');
        if (!text.includes('window.__ew = ')) text = text.slice(0, at) + hookText + text.slice(at);
        text = text.replace('<head>', '<head><base href="' + base + '"><script>window.__errs = []; addEventListener("error", e => __errs.push(e.message + " @" + e.lineno + ":" + e.colno)); addEventListener("unhandledrejection", e => __errs.push("rejected: " + e.reason));' + (wasmUrl ? ' const fetchLive = window.fetch; window.fetch = (u, o) => fetchLive(String(u).endsWith("ew.wasm") ? "' + wasmUrl + '" : u, o);' : '') + '</script>');
        history.replaceState(null, '', base + '?world=' + encodeURIComponent(blob));
        document.open(); document.write(text); document.close();
      }).catch(e => { window.__bootError = String(e); });
      return 1;`;
    await be.exec(boot, [blob, base, hookText, end, !!pageFile, wasmUrl]);
    const opened = await waitOpen(be);
    log(`world open ${JSON.stringify(opened)}`);
    if (o.bench) { await benchOn(be, o, out); return; }
    await be.exec(`return (${lib})(${findForest})`);
    const info = await be.exec('return window.__dev.info()');
    summary.info = info; log(`screen ${info.innerW}x${info.innerH} dpr ${info.dpr}, map ${JSON.stringify(info.rect)}, ${info.gl}, longtask ${info.longtask}`);
    if (!info.longtask) log('this browser reports no long tasks');

    if (wantShots) {
      await be.exec('window.__dev.mark(true)'); await sleep(500);
      summary.calib = join(out, 'shots', 'calib.png'); writeFileSync(summary.calib, await be.shot());
      await be.exec('window.__dev.mark(false)');
    }

    // 3. the scripts, at a place with crowns
    const forest = o.at ? { x: +o.at.split(',')[0], y: +o.at.split(',')[1] } : await be.exec('return window.__dev.findForest()');
    if (!forest) throw new Error('no square with tall crowns in this world');
    summary.place = forest; log(`place ${JSON.stringify(forest)}`);
    const early = (o.early ?? o.local) === 'yes', shots = [];
    let recording = null; // whether the hub records the screen: asked once
    for (const spec of which) {
      const [name, at] = spec.split(':'), key = spec.replace(':', '-'), t0 = Date.now();
      const restMpp = at === 'island' ? info.cellM / info.fitS : at === 'mix' ? await be.exec('return window.__dev.mixMpp(0.5, arguments[0])', [+(o.from ?? 1)]) : +(at ?? CLOSE_MPP);
      const sc = scripts(info, o.hold === 'yes' ? 0 : 1 / PLAY_MONTH_S, restMpp, +(o.settle ?? LOAD_MOST_MS / 1000) * 1000, replay)[name];
      if (!sc || !restMpp) throw new Error(`no script ${spec}`);
      if (!sc.until) await be.exec('window.__dev.view(arguments[0], arguments[1], arguments[2])', [sc.view?.x ?? forest.x, sc.view?.y ?? forest.y, sc.mpp]);
      const settled = sc.until ? false : await waitFor(be, `view ${key} settles`, 'return window.__dev.state()', v => v.settled && v.programs, +(o.settle ?? SETTLE_MOST_MS / 1000) * 1000).then(() => true, () => false);
      if (!sc.until) log(`script ${key}: view ${settled ? 'settled' : 'not settled'} after ${((Date.now() - t0) / 1000).toFixed(0)} s`);
      const sync = []; // the page's clock against this one
      for (let i = 0; i < 3; i++) { const a = Date.now(), d = await be.exec('return window.__dev.stamp()'), b = Date.now(); sync.push({ rtt: b - a, offset: d - (a + b) / 2 }); }
      const clock = sync.sort((x, y) => x.rtt - y.rtt)[0];
      if (!sc.until) await waitFor(be, 'the check makes its pipelines', 'return window.__dev.warm()', v => v === true, SETTLE_MOST_MS);
      if (sc.play) await be.exec('window.__dev.play(arguments[0])', [sc.play]);
      if (!sc.until && be.record && recording !== false) recording = await be.record.start().then(() => { log('the hub records the screen'); return true; }, e => { summary.recording = `the hub gives no screen recording (${String(e.message).slice(0, 160)}); the pictures are the screenshots and the flagged frames`; log(summary.recording); return false; });
      const sent = Date.now(), { epoch } = await be.exec('return window.__dev.run(arguments[0])', [{ check: CHECK_EVERY, early, clean: sc.still ? EARLY_CLEAN : 0, redraw: sc.redraw, replay: sc.replay, phases: sc.phases, laterMs: LIFT_LATER_MS, strokes: sc.strokes, ms: sc.ms, until: sc.until, view: sc.until ? [forest.x, forest.y, sc.mpp] : undefined }]);
      const startNode = epoch - clock.offset; // when the script began, on this machine's clock
      log(`script ${key} started (${sc.about}); the hub took ${Date.now() - sent} ms to answer`);
      const mine = [];
      while (wantShots && !sc.until && !early && Date.now() < startNode + sc.ms + 500) {
        const a = Date.now(), png = await be.shot().catch(e => { log(`screenshot failed: ${String(e.message).slice(0, 120)}`); return null; }), b = Date.now();
        if (!png) { await sleep(500); continue; }
        const file = join(out, 'shots', `${String(shots.length + 1).padStart(3, '0')}_${key}.png`);
        writeFileSync(file, png);
        const rec = { file, script: key, from: a - startNode, to: b - startNode, size: pngSize(png) };
        mine.push(rec); shots.push(rec);
      }
      const wait = sc.until || early ? 0 : startNode + sc.ms + 800 - Date.now();
      if (wait > 0) await sleep(wait);
      const res = await waitFor(be, `script ${key} result`, 'return window.__dev.result()', v => !!v, sc.until || early ? sc.ms + 20e3 : 20e3);
      if (sc.play) await be.exec('window.__dev.play(null)');
      if (recording) await be.record.stop().then(b64 => { const mp4 = join(out, `video_${key}.mp4`); writeFileSync(mp4, Buffer.from(b64, 'base64')); videoSheets(out, key, mp4); }, e => log(`the recording of script ${key} was not given: ${String(e.message).slice(0, 160)}`));
      res.state = await be.exec('return window.__dev.dump()');
      log(`state at the end of ${key}: ${JSON.stringify(res.state)}`);
      writeFileSync(join(out, `log_${key}.json`), JSON.stringify(res));
      // (The statistics are made from the log's files, `analyse`, so a run can be read again.)
      summary.scripts[key] = { about: sc.about, settledAtStart: settled, clock, pointerEvents: res.sent, months: res.months, worstTimerLateMs: res.late, slowSubmits: res.slow.length ? res.slow : undefined, slowLooks: res.looks.length ? res.looks : undefined, programs: res.programs.length ? res.programs : undefined, longTasks: res.long.length ? res.long : undefined,
        phases: Object.fromEntries(sc.phases.map(([n, a, b, mv, kind]) => [n, { moving: !!mv, kind: kind ?? (mv ? 'pan' : 'rest'), from: a, ms: b - a }])), load: sc.until || undefined, shots: mine };
      log(`script ${key}: worst gap ${stats(res.L, [[0, res.ms + 50]]).worstGapMs.toFixed(0)} ms, ${mine.length} screenshots`);
      if (early && (res.checks.some(c => c.bad) || res.plates.some(x => x.bad))) { log('a picture is wrong: the run stops here'); break; }
    }
    summary.pageErrors = await be.exec('return window.__errs');
    summary.shots = shots;
  } catch (e) {
    failure = e;
  } finally {
    clearTimeout(deadline);
    await be.close();
  }
  if (summary.info) analyse(out, summary);
  if (failure) throw failure;
}

/** The ground-cost bench (ground-cost/bench.js, in the page of ground-cost/dist.mjs): starts it, prints its log lines as they come, writes the rows and the tables. */
async function benchOn(be, o, out) {
  const run = o.bench === 'parts' ? 'window.__gp.run' : 'window.__gc.run';
  await be.exec(`window.__gcDone = false; ${run}(arguments[0]).then(() => { window.__gcDone = true; }, e => { window.__gcLog.push("failed: " + e.message); window.__gcDone = true; }); return 1;`, [o['bench-opts'] ? JSON.parse(o['bench-opts']) : {}]);
  let seen = 0;
  for (;;) {
    const v = await be.exec('return [window.__gcLog.slice(arguments[0]), window.__gcDone]', [seen]);
    for (const line of v[0]) log(line);
    seen += v[0].length;
    if (v[1]) break;
    await sleep(5000);
  }
  const parts = o.bench === 'parts';
  const rows = await be.exec(parts ? 'return window.__gpResult' : 'return window.__gcResult'), tables = await be.exec(parts ? 'return window.__gpTables()' : 'return window.__gcTables(window.__gcResult, window.__gcStatics, window.__gcParts, window.__gc.SIZES.map(s => s[0]))');
  writeFileSync(join(out, 'bench.json'), JSON.stringify(rows)); writeFileSync(join(out, 'bench.md'), tables + '\n');
  console.log(tables);
}

/** The names of the columns of the log's `book` (page.mjs `book`): jobs sent by kind (cost.ts `BOOK.jobs`), then ms of composing
 * ms of making programs on the page's thread, then the ms the thread spent making and sending a job of each kind (cost.ts `BOOK.sendMs`), then the work the jobs held (`BOOK.units`), then the ms of the parts of drawing a plate (`BOOK.plateParts`), then what a ground job wrote for the first time (`BOOK.groundFirst`), then the ms of the parts of a draw of the live map's bindings (`BOOK.landParts`), then the frames a plate in hand was refused and why (`BOOK.refused`), then the ms of a month's frame, whole and by parts (`BOOK.month`). */
const BOOK_COLUMNS = ['plate', 'ground', 'detail', 'readback', 'animals', 'compose ms', 'programs ms', 'send plate ms', 'send ground ms', 'send detail ms', 'send readback ms', 'send animals ms', 'plate px', 'decide cells', 'ground bytes', 'detail bytes', 'animals bytes', 'month squares', 'plate begin ms', 'plate decide ms', 'plate page ms', 'plate ground ms', 'plate lay ms', 'ground first tile', 'ground first layer', 'ground first depth', 'land table ms', 'land flows ms', 'land rock ms', 'land wind ms', 'land fallen ms', 'land fire ms', 'land under ms', 'plate refused programs', 'plate refused data', 'plate refused begin', 'world frames', 'month steps ms', 'month land ms', 'month tiles ms', 'month cover ms', 'month creatures ms', 'month herds ms', 'month treks ms', 'month cover write ms', 'month flows build ms', 'month flood build ms', 'frame support ms', 'frame month step ms', 'frame resize ms', 'frame overlay ms', 'map draw ms', 'gpu submit ms','frames in flight', 'card behind ms', 'fence age ms', 'frame look ms', 'frame plan ms', 'frame commit ms', 'step table ms', 'step table both ms', 'step cover make ms', 'step cover copy ms', 'step cover lay ms', 'step cover half ms','draw calls','plates instances','members instances','signs instances','cover generations','cover generation bytes','cover generation kinds','land generations','land generation bytes'];
/** How many wrong plates the report names. */
const PLATES_NAMED = 6;
/** How many of the longest frame gaps the report names, each with what the page did between its two frames. */
const GAPS_NAMED = 8;

/** The longest gaps between two frames of log `L`, each with the jobs sent and the ms spent between its two frames. */
function worstGaps(L) {
  if (!L.book?.length) return [];
  const at = L.t.map((t, i) => i).slice(1).sort((i, j) => (L.t[j] - L.t[j - 1]) - (L.t[i] - L.t[i - 1])).slice(0, GAPS_NAMED);
  return at.map(i => ({ at: L.t[i - 1], ms: L.t[i] - L.t[i - 1],
    what: BOOK_COLUMNS.map((name, k) => [name, L.book[i][k] - L.book[i - 1][k]]).filter(([, v]) => v > 0).map(([name, v]) => `${name} ${Number.isInteger(v) ? v : v.toFixed(0)}`).join(', ') }));
}

/** The load script's phases from its log: from the view's set to the first frame with nothing uncovered (the first picture), to the first with every pixel sharp, to the last
 * frame (settled, where the page said so, else the time ran out). */
function loadOf(L) {
  const end = L.t.length - 1, first = ok => { const i = L.t.findIndex((_, j) => ok(j)); return i < 0 ? end : i; };
  const a = first(j => L.unc[j] === 0), b = Math.max(a, first(j => L.unc[j] === 0 && L.soft[0][j] >= SHARP_SHARE));
  const span = (i, j) => ({ moving: false, from: L.t[i], ms: Math.max(L.t[j] - L.t[i], 1) });
  return { loadMs: { firstPicture: L.t[a], allSharp: L.t[b], settled: L.t[end], didSettle: L.set[end] === 1 },
    phases: { to_first_picture: { moving: false, from: 0, ms: Math.max(L.t[a], 1) }, to_all_sharp: span(a, b), to_settled: span(b, end) } };
}

/** The no-pop measure of a script (frame-check.mjs `pop`; pixels of the small picture of the plates the map composes, between two composed frames that followed each other with the camera still): the pairs, the pixels over the
 * field's rate bound where it moved (a pop: none allowed; pairs where a level fell, a plate lost, are counted apart), the pixels over `POP_MOST` of 255 where it was at rest (a pop too), and for the record the most a pixel
 * changed and the pixels over `POP_MOST` in all. */
function popOf(pops) {
  const pairs = pops.filter(p => p.frames === 1), sum = (list, f) => list.reduce((n, p) => n + f(p), 0);
  return { pairs: pairs.length, rate: sum(pairs.filter(p => p.moving && !p.fell), p => p.rateOver), rest: sum(pairs.filter(p => !p.moving), p => p.over), fell: pairs.filter(p => p.fell).length,
    over: sum(pairs, p => p.over), most: pairs.reduce((m, p) => Math.max(m, p.most), 0) };
}

/** The picture check of a script (frame-check.mjs): the samples (`checks`: ms, share of small pixels wrong), how many frames were wrong, the worst share and the seconds that held a wrong frame. */
function checkOf(checks, size, plates, notCompared) {
  const wrong = checks.filter(c => c.bad);
  const worst = checks.reduce((w, c) => (!w || c.share > w.share ? c : w), null);
  const badPlates = plates.filter(x => x.bad), steps = plates.filter(x => x.step);
  return { plates: { compared: plates.length, wrong: badPlates.length, steps: steps.length, stepLevels: [...new Set(steps.map(x => x.at.depth))].sort((x, y) => x - y).map(d => { const at = steps.filter(x => x.at.depth === d); return { texelM: at[0].texelM, n: at.length, worst: Math.max(...at.map(x => x.stepShare)) }; }), stepWorst: steps.reduce((w, x) => (!w || x.stepShare > w.stepShare ? x : w), null), worst: plates.reduce((w, x) => (!w || x.share > w.share ? x : w), null), notCompared, list: badPlates.slice(0, PLATES_NAMED) }, size, sampled: checks.length, wrongFrames: wrong.length, worstShare: worst?.share ?? 0, worstLimit: worst?.limit, worstSpread: worst?.spread, wrongSeconds: new Set(wrong.map(c => Math.floor(c.t / 1000))).size, firstWrongS: wrong.length ? wrong[0].t / 1000 : null };
}

/** What the owner sees, from a script's log `L` and its phases (name, `kind`, `moving`, `from`, `ms`): the frames with a cell `FLAT_LEVELS` levels soft or more (flat), the share of the screen two or more
 * levels soft, time-weighted, in each phase (a rest counts from `LIFT_SPELL_MOST_S` after its start) against the limit of its kind, the longest spell two or more levels soft from a lift, the most months the
 * screen is behind the world at rest, and `fails`, a line for each rule broken. Besides: the megapixels of plates drawn a second while plates are wanted, the frames with no job while a plate waits for
 * ground, and the batches with ground tiles a second. */
function verdictOf(L, phases, steps) {
  const n = L.t.length, dt = i => (i + 1 < n ? L.t[i + 1] - L.t[i] : 0), most = L.most ?? [], soft2 = i => L.soft[2][i] + L.soft[3][i], col = c => BOOK_COLUMNS.indexOf(c), seconds = (L.t[n - 1] - L.t[0]) / 1000;
  const flat = most.filter(v => v >= FLAT_LEVELS).length, flatWorst = Math.max(0, ...most), fails = [];
  const byPhase = Object.entries(phases).map(([name, p]) => {
    const from = p.from + (p.moving ? 0 : LIFT_SPELL_MOST_S * 1000), to = p.from + p.ms, at = L.t.map((t, i) => i).filter(i => L.t[i] >= from && L.t[i] < to);
    const time = at.reduce((a, i) => a + dt(i), 0), share = time ? at.reduce((a, i) => a + dt(i) * soft2(i), 0) / time : 0;
    return { name, kind: p.kind, share, limit: SOFT_SHARE_MOST[p.kind], behind: p.moving ? 0 : Math.max(0, ...at.map(i => (L.behind ?? [])[i] ?? 0)) };
  });
  const spells = Object.values(phases).filter(p => p.moving).map(p => { const end = p.from + p.ms, j = L.t.findIndex((t, i) => t >= end && soft2(i) <= SOFT_EPS); return ((j < 0 ? L.t[n - 1] : L.t[j]) - end) / 1000; });
  const spell = Math.max(0, ...spells), behind = Math.max(0, ...byPhase.map(p => p.behind));
  const strays = (L.strays ?? []).filter(v => v > 0).length;
  if (strays) fails.push(`${strays} composed frames read a plate of a month other than the one shown (or, in a fade, the one fading in): the screen must show one month`);
  if (flat) fails.push(`${flat} frames with a cell ${FLAT_LEVELS} or more levels soft (flat), worst ${flatWorst}`);
  for (const p of byPhase) if (p.share > Math.max(p.limit, SOFT_EPS)) fails.push(`${p.name}: ${(100 * p.share).toFixed(1)}% of the screen 2 or more levels soft (limit ${100 * p.limit}%)`);
  if (spell > LIFT_SPELL_MOST_S) fails.push(`${spell.toFixed(1)} s of 2 or more levels soft after a lift (limit ${LIFT_SPELL_MOST_S} s)`);
  if (behind > BEHIND_MOST) fails.push(`the screen ${behind} months behind the world at rest (limit ${BEHIND_MOST})`);
  if (steps) fails.push(`${steps} plates with a level step`);
  const wanted = i => (L.why[i] ?? '').includes('plates not current'), wantedS = L.t.reduce((a, t, i) => a + (wanted(i) ? dt(i) : 0), 0) / 1000;
  const mp = L.t.reduce((a, t, i) => a + (wanted(i) && i + 1 < n ? L.mp[i + 1] - L.mp[i] : 0), 0), waiting = L.t.map((t, i) => i).filter(i => i > 0 && L.gwait?.[i] > 0);
  return { flat, flatWorst, byPhase, spell, behind, fails, wantedS, mpPerS: wantedS ? mp / wantedS : null, waitingFrames: waiting.length, waitingNoJob: waiting.filter(i => L.jobs[i] === L.jobs[i - 1]).length,
    tilesPerS: seconds > 0 && L.book?.length ? (L.book[n - 1][col('ground')] - L.book[0][col('ground')]) / seconds : null };
}

/** The verdict of the load script from its log: it fails where the page never settled, or never had every pixel sharp, in the time given. */
function loadVerdictOf(L, loadMs) {
  const sharp = L.t.findIndex((t, i) => L.unc[i] === 0 && L.soft[0][i] >= SHARP_SHARE), fails = [];
  if (sharp < 0) fails.push(`the view was never all sharp in ${(L.t[L.t.length - 1] / 1000).toFixed(0)} s (the last frame ${(100 * (1 - L.soft[0][L.t.length - 1])).toFixed(0)}% of the screen soft)`);
  if (!loadMs.didSettle) fails.push(`the page did not settle in ${(loadMs.settled / 1000).toFixed(0)} s`);
  return { fails };
}

/** Each moving phase (a gesture) of a script: the seconds from the fingers' lift to the first frame with every pixel sharp (null: none before the log's end), and from its start to
 * that frame the MB sent to the card (ground, detail and animals) and the megapixels of plates drawn. */
function gesturesOf(L, phases) {
  const col = n => BOOK_COLUMNS.indexOf(n), since = (i, j, names) => names.reduce((x, n) => x + L.book[j][col(n)] - L.book[i][col(n)], 0);
  const sharp = j => L.unc[j] === 0 && L.soft[0][j] >= SHARP_SHARE;
  return Object.entries(phases).filter(([, p]) => p.moving).map(([name, p]) => {
    const end = p.from + p.ms, i = Math.max(0, L.t.findIndex(t => t >= p.from)), k = L.t.findIndex((t, j) => t >= end && sharp(j)), j = k < 0 ? L.t.length - 1 : k;
    return { name, sharpAfterS: k < 0 ? null : (L.t[k] - end) / 1000, uploadMb: since(i, j, ['ground bytes', 'detail bytes', 'animals bytes']) / 1e6, drawnMp: L.mp[j] - L.mp[i] };
  });
}

/** `files` (pictures) as a contact sheet `cols` wide in `file`. */
function tile(files, cols, file) {
  writeFileSync(`${file}.txt`, files.map(c => `file '${c}'\nduration 1`).join('\n') + '\n');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', `${file}.txt`, '-vf', `tile=${cols}x${Math.ceil(files.length / cols)}:padding=4:color=gray`, '-frames:v', '1', file]);
}

/** The contact sheets of a screen recording, `VIDEO_FPS` frames a second (`video_KEY_NN.jpg`, `SHEET_COLS` x `SHEET_ROWS` frames each). */
function videoSheets(out, key, mp4) {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', mp4, '-vf', `fps=${VIDEO_FPS},scale=200:-1,tile=${SHEET_COLS}x${SHEET_ROWS}:padding=4:color=gray`, join(out, `video_${key}_%02d.jpg`)]);
}

/** The pairs of pictures the check kept (`items`: `a` and `b` as base64 of RGBA, `w` x `h`, `text`: wrong frames, each beside the plates' view; wrong plates, each beside its parent's quarter), each pair enlarged `scale` times (nearest neighbour), as `NAME.jpg` with the pictures in `flags/`. */
function flagSheet(out, name, items, scale) {
  const dir = join(out, 'flags'), cells = [];
  mkdirSync(dir, { recursive: true });
  items.forEach((k, i) => {
    const base = join(dir, `${name}_${i}`), put = (n, b64) => writeFileSync(`${base}_${n}.rgba`, Buffer.from(b64, 'base64')), cell = `${base}.png`;
    put('a', k.a); put('b', k.b);
    const raw = n => ['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${k.w}x${k.h}`, '-i', `${base}_${n}.rgba`];
    const graph = tail => `[0:v]scale=iw*${scale}:ih*${scale}:flags=neighbor[a];[1:v]scale=iw*${scale}:ih*${scale}:flags=neighbor[b];[a][b]hstack,format=rgb24${tail}`;
    try { execFileSync('ffmpeg', ['-v', 'error', '-y', ...raw('a'), ...raw('b'), '-filter_complex', graph(`,drawtext=text='${k.text}':x=4:y=4:fontsize=14:fontcolor=white:box=1:boxcolor=black@0.6`), '-frames:v', '1', cell]); }
    catch { execFileSync('ffmpeg', ['-v', 'error', '-y', ...raw('a'), ...raw('b'), '-filter_complex', graph(''), '-frames:v', '1', cell]); }
    cells.push(cell);
  });
  if (cells.length) tile(cells, 3, join(out, `${name}.jpg`));
}

/** The contact sheet of the screenshots and of the wrong frames, the JSON summary and the text report. */
function analyse(out, summary) {
  mkdirSync(join(out, 'shots'), { recursive: true });
  for (const [key, sc] of Object.entries(summary.scripts)) {
    const { L, checks, size, kept, keptPlates, plates, pops, notCompared, dropped } = JSON.parse(readFileSync(join(out, `log_${key}.json`), 'utf8'));
    sc.check = checkOf(checks, size, plates, notCompared);
    sc.pop = popOf(pops);
    sc.dropped = dropped;
    flagSheet(out, `flags_${key}`, kept.map(k => ({ ...k, text: `${key} ${(k.t / 1000).toFixed(1)}s ${(100 * k.share).toFixed(1)}pc of pixels wrong (frame, then the plates view)` })), 4);
    flagSheet(out, `plates_${key}`, keptPlates.map(k => ({ ...k, text: `${key} ${(k.t / 1000).toFixed(1)}s plate ${k.at.depth}/${k.at.x}/${k.at.y} v${k.version} ${(k.texelM).toPrecision(2)} m a texel ${(100 * k.share).toFixed(0)}pc wrong (plate halved, then its parent quarter)` })), 2);
    if (sc.load) Object.assign(sc, loadOf(L));
    const phases = Object.values(sc.phases), range = p => [p.from, p.from + p.ms], most = Math.max(...phases.map(p => p.from + p.ms));
    sc.whole = stats(L, [[0, most + 50]]);
    sc.moving = stats(L, phases.filter(p => p.moving).map(range)); sc.rest = stats(L, phases.filter(p => !p.moving).map(range));
    for (const p of phases) Object.assign(p, stats(L, [range(p)]));
    sc.worstGaps = worstGaps(L);
    sc.gestures = gesturesOf(L, sc.phases);
    sc.verdict = sc.load ? loadVerdictOf(L, sc.loadMs) : verdictOf(L, sc.phases, sc.check.plates.steps);
  }
  const info = summary.info, shots = summary.shots ?? [], vp = summary.viewport ?? (summary.calib ? viewportIn(summary.calib) : null);
  summary.viewport = vp;
  for (const s of shots) {
    const k = vp ? vp.w / info.innerW : s.size.w / info.innerW, o = vp ?? { x: 0, y: 0 };
    const box = { x: Math.round(o.x + info.rect.x * k), y: Math.round(o.y + info.rect.y * k), w: Math.round(info.rect.w * k), h: Math.round(info.rect.h * k) };
    s.box = box;
    const sc = summary.scripts[s.script], mid = (s.from + s.to) / 2;
    s.phase = (sc && Object.entries(sc.phases).find(([, p]) => mid >= p.from && mid < p.from + p.ms)?.[0]) ?? (mid > 0 ? 'after' : 'lead');
    s.at = mid / 1000;
  }
  // the contact sheet: each screenshot cropped to the map, labelled script, seconds and phase
  const cells = [];
  shots.forEach((s, i) => {
    const small = join(out, 'shots', `cell_${String(i + 1).padStart(3, '0')}.jpg`), text = `${s.script} ${s.at.toFixed(1)}s ${s.phase}`;
    const crop = `crop=${s.box.w}:${s.box.h}:${s.box.x}:${s.box.y},scale=220:-1`;
    try { execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', s.file, '-vf', `${crop},drawtext=text='${text}':x=4:y=4:fontsize=13:fontcolor=white:box=1:boxcolor=black@0.6`, small]); }
    catch { execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', s.file, '-vf', crop, small]); }
    cells.push(small);
  });
  if (cells.length) {
    tile(cells, Math.min(8, cells.length), join(out, 'sheet.jpg'));
  }
  writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 1));
  const f = (x, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : '-');
  const lines = [`device: ${summary.device?.deviceName ?? summary.device?.['appium:deviceName'] ?? '?'} ${summary.device?.platformVersion ?? ''}`, `ua: ${summary.ua}`, `place: ${JSON.stringify(summary.place)} squares, ${CLOSE_MPP} m/css px`, `gpu: ${info.gl}; screen ${info.innerW}x${info.innerH} css px, dpr ${info.dpr}; page: ${summary.mode}`, ...(summary.recording ? [`recording: ${summary.recording}`] : []), ''];
  for (const [key, sc] of Object.entries(summary.scripts)) {
    if (sc.loadMs) lines.push(`script ${key}: ${sc.about}`, `  to first picture ${f(sc.loadMs.firstPicture / 1000)} s, to all sharp ${f(sc.loadMs.allSharp / 1000)} s, to settled ${f(sc.loadMs.settled / 1000)} s${sc.loadMs.didSettle ? '' : ' (not settled: the time ran out)'}; worst timer lateness ${f(sc.worstTimerLateMs, 0)} ms`);
    else lines.push(`script ${key}: ${sc.about}`, `  view settled at start: ${sc.settledAtStart}; pointer events ${sc.pointerEvents}${sc.months === undefined ? '' : `; months played ${sc.months}`}; worst timer lateness ${f(sc.worstTimerLateMs, 0)} ms`);
    for (const [n, p] of [['whole', sc.whole], ['moving', sc.moving], ['at rest', sc.rest], ...Object.entries(sc.phases)]) {
      lines.push(`  ${n.padEnd(11)} ${f(p.fps)} fps, ${p.frames} frames, worst gap ${f(p.worstGapMs, 0)} ms, gaps >50/100/250/500: ${GAPS.map(g => p.over[`gap>${g}`]).join('/')}; composed ${f(p.composedFps)} fps, worst gap between ${f(p.worstComposedGapMs, 0)} ms; uncovered in ${p.framesUncovered} frames (most ${p.uncoveredPxMost} px); soft 0/1/2/3+ levels ${p.softShare.map(v => f(100 * v, 0)).join('/')} %; settled ${f(100 * p.settledShare, 0)}%${p.unsettledBy ? ` (waits for: ${p.unsettledBy})` : ''}${p.liveWaitsFor ? `; live layer waits for ${p.liveWaitsFor}` : ''}${p.signsNotLaid ? `; signs not laid: ${p.signsNotLaid}` : ''}${p.herdsChanged ? `; herds changed by ${p.herdsChanged}` : ''}; work sent (kinds in batches) ${f(p.jobsPerS)} a s, fences ${f(p.fencesPerFrame, 2)} a frame`);
    }
    for (const g of sc.worstGaps ?? []) lines.push(`  gap ${f(g.ms, 0)} ms at ${f(g.at / 1000, 2)} s: ${g.what || 'no job, compose or program'}`);
    for (const p of sc.programs ?? []) lines.push(`  program ${p.name} (${p.how}) made ${f(p.made_ms, 0)} ms after its send, page ${f(p.page_ms, 0)} ms, done at ${f(p.at / 1000, 2)} s`);
    for (const s of sc.slowLooks ?? []) lines.push(`  slow look at the fences ${f(s.ms, 0)} ms at ${f(s.at, 0)}; ${s.flight} fences open`);
    for (const s of sc.slowSubmits ?? []) lines.push(`  slow submit ${f(s.ms, 0)} ms at ${f(s.at, 0)}: drew ${s.drew.join(', ') || 'none'}; ${s.calls} draw calls, instances ${Object.entries(s.instances).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}; ${s.flight} frames in flight; textures made in it: ${s.made.join(', ') || 'none'}; first bound without a touch: ${s.first.join(', ') || 'none'}`);
    if (sc.longTasks) lines.push(`  long tasks: ${sc.longTasks.length}, longest ${f(Math.max(...sc.longTasks.map(x => x[1])), 0)} ms`);
    const c = sc.check, v = sc.verdict;
    if (v?.byPhase) lines.push(`  verdict: ${v.fails.length ? 'FAIL' : 'PASS'}; flat frames ${v.flat} (most levels soft ${v.flatWorst}); 2 or more levels soft by phase ${v.byPhase.map(p => `${p.name} ${f(100 * p.share)}% (limit ${100 * p.limit}%)`).join(', ')}; longest spell after a lift ${f(v.spell)} s (limit ${LIFT_SPELL_MOST_S}); screen behind the world at rest at most ${v.behind} months (limit ${BEHIND_MOST})`);
    if (v?.byPhase) lines.push(`  plates: ${v.mpPerS === null ? 'none wanted' : `${f(v.mpPerS, 2)} MP/s drawn while plates were wanted (${f(v.wantedS)} s)`}; frames with no batch of work while a plate waits for ground ${v.waitingNoJob} of ${v.waitingFrames}; batches with ground tiles a second ${f(v.tilesPerS)}`);
    lines.push(`  no pop: ${sc.pop.pairs} frame pairs at a still camera: ${sc.pop.rate} pixels over the field's rate bound, ${sc.pop.rest} over ${POP_MOST}/255 at rest (for the record: ${sc.pop.over} pixels over ${POP_MOST}/255, most ${sc.pop.most}/255; ${sc.pop.fell} pairs with a level fallen)`);
    lines.push(`  picture check (${c.size ? c.size.join('x') : '?'} small pixels): ${c.sampled} frames, ${c.wrongFrames} wrong, worst ${f(100 * c.worstShare)}% of pixels, ${c.wrongSeconds} s with a wrong frame (limit there ${f(100 * (c.worstLimit ?? 0))}%; raw difference of its pixels, of 255, half/90%/99% at most ${(c.worstSpread ?? []).join('/')})${c.firstWrongS === null ? '' : `, the first at ${f(c.firstWrongS)} s`}`);
    const lv = c.plates, where = x => `plate ${x.at.depth}/${x.at.x}/${x.at.y} (${x.texelM.toPrecision(3)} m a texel)`, plate = x => `${where(x)} of version ${x.version} (parent ${x.parentVersion}): ${f(100 * x.share)}% of texels wrong`;
    lines.push(`  level check: ${lv.compared} plates compared with their parents, ${lv.wrong} wrong${lv.worst ? `, worst ${plate(lv.worst)}, raw difference at most ${lv.worst.spread.join('/')}` : ''}; not compared: ${Object.entries(lv.notCompared).map(([k, n]) => `${k} ${n}`).join(', ')}`);
    for (const x of lv.list) lines.push(`    wrong ${plate(x)} at ${f(x.t / 1000)} s`);
    if (lv.steps) lines.push(`  level steps (a colour step between levels, no wrong plate): ${lv.steps} plates, worst ${where(lv.stepWorst)} of version ${lv.stepWorst.version}: ${f(100 * lv.stepWorst.stepShare)}% of texels over ${CHECK.PIXEL_DIFF}; by level (m a texel: plates, worst share of texels over ${CHECK.PIXEL_DIFF}): ${lv.stepLevels.map(l => `${l.texelM.toPrecision(3)}: ${l.n}, ${f(100 * l.worst)}%`).join('; ')}`);
    for (const g of sc.gestures ?? []) lines.push(`  gesture ${g.name}: ${g.sharpAfterS === null ? 'not all sharp by the end of the log' : `all sharp ${f(g.sharpAfterS)} s after the fingers lift`}; ${f(g.uploadMb)} MB sent, ${f(g.drawnMp)} Mpx of plates drawn`);
    lines.push(`  screenshots: ${shots.filter(x => x.script === key).length} (sheet.jpg)`);
  }
  const all = Object.values(summary.scripts).map(sc => sc.whole), checks = Object.values(summary.scripts).map(sc => sc.check), sum = f => checks.reduce((n, c) => n + f(c), 0);
  const sampled = sum(c => c.sampled), wrong = sum(c => c.wrongFrames) + sum(c => c.plates.wrong), uncovered = all.reduce((n, p) => n + p.framesUncovered, 0);
  lines.push('', `frames with uncovered pixels: ${uncovered} of ${all.reduce((n, p) => n + p.frames, 0)} (must be 0)`);
  const errors = [...[...(summary.pageErrors ?? []), ...Object.entries(summary.scripts).flatMap(([k, sc]) => sc.dropped.map(d => `${k}: the log left out ${d}, which is no plain data`))].reduce((m, e) => m.set(e, (m.get(e) ?? 0) + 1), new Map())];
  const popped = Object.entries(summary.scripts).filter(([, sc]) => sc.pop.rate > 0 || sc.pop.rest > 0).map(([key, sc]) => `${key}: ${sc.pop.rate} pixels changed by more than the field's rate allows and ${sc.pop.rest} by more than ${POP_MOST}/255 at rest, between two frames at a still camera: the screen pops`);
  const reasons = [...(!sampled ? ['the picture check made no sample'] : []), ...popped, ...(wrong ? [`${wrong} of ${sampled + sum(c => c.plates.compared)} checks (frames and plates) wrong, worst frame ${f(100 * Math.max(...checks.map(c => c.worstShare)))}% of small pixels, ${sum(c => c.wrongSeconds)} s with a wrong frame`] : []),
    ...(uncovered ? [`${uncovered} frames with uncovered pixels`] : []), ...(errors.length ? [`${errors.reduce((n, [, k]) => n + k, 0)} page errors`] : []),
    ...Object.entries(summary.scripts).flatMap(([key, sc]) => sc.verdict.fails.map(x => `${key}: ${x}`))];
  lines.unshift(reasons.length ? `FAIL: ${reasons.join('; ')}` : `PASS: no rule broken (${sampled} frames and ${sum(c => c.plates.compared)} plates checked, worst frame ${f(100 * Math.max(...checks.map(c => c.worstShare)))}% of small pixels)`, '');
  if (errors.length) lines.push('', `page errors: ${errors.map(([m, n]) => `${m} (${n} times)`).join(' | ')}`);
  writeFileSync(join(out, 'report.txt'), lines.join('\n') + '\n');
  console.log(lines.join('\n'));
  log(`written: ${join(out, 'summary.json')}, ${join(out, 'report.txt')}, ${cells.length ? join(out, 'sheet.jpg') : 'no sheet'}`);
}

// Node's fetch uses the container's proxy only when asked to.
if (process.env.HTTPS_PROXY && !process.env.NODE_USE_ENV_PROXY) {
  const run = spawn(process.execPath, [...process.argv.slice(1)], { stdio: 'inherit', env: { ...process.env, NODE_USE_ENV_PROXY: '1', NODE_NO_WARNINGS: '1' } });
  run.on('exit', code => process.exit(code ?? 1));
} else {
  main().catch(e => { console.error(e); process.exit(1); });
}
