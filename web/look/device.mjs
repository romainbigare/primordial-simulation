// The map on a real iPhone (LambdaTest's real-device cloud, driven over WebDriver) or, with `--local`, in this machine's
// headless browser: the owner's world is pushed into the page, scripted fingers (synthetic pointer events on the map's
// canvas, the path a finger takes: web/src/map-pointer.ts) pan and pinch it, the page logs every animation frame and
// what the map shows, and the hub takes screenshots meanwhile. It writes the log, a JSON summary, a text report and a
// contact sheet. One session a run, always deleted at the end (it uses paid minutes). `--device NAME` asks for that
// model alone and ends the session at once if the hub gives another, so a run before a change and a run after it are of
// one phone.
//
//   node web/look/device.mjs [--page FILE] [--out DIR] [--scripts load,a,b,c] [--no-shots yes] [--local yes]
//        [--device "iPhone 16" | --devices "iPhone 15,iPhone 14,iPhone 13"] [--world SNAPSHOT.bin.gz] [--at X,Y]
//        [--settle SECONDS] [--os 18]
//   node web/look/device.mjs --analyse DIR [--top Y]
//   node web/look/device.mjs --compile yes [--device "iPhone 16"] [--budget SECONDS] [--parts alone,together,variants] [--heavy cover,land,marks,members,reach] [--out DIR] [--local yes]   (the compile bench: look/compile.mjs; no world, no page)
//
// The shipped page holds no `window.__ew`: the tool puts the picture tool's hooks (page.mjs `HOOKS`) at the end of the
// page's script. With no `--page` it takes the live page's own text (fetched by the phone, so main as deployed); with
// `--page FILE` it pushes that built page (web/dist/index.html) to the phone and runs it from the live site's address,
// so its textures and ew.wasm come from the live site. The world is the owner's (docs/workflow.md 4): seed 1, size 32,
// band 20,65, the takers from year 10, year 20.
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOOKS, SCRIPT_END } from './page.mjs';
import { compileBench, BUDGET_S, PARTS, HEAVY } from './compile.mjs';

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
/** Script d's world: a month passes every this many seconds (the worker's least rate, no share of the card's time), so a month's picture is drawn while the view pans. */
const PLAY_MONTH_S = 2;
/** A screenshot pixel is the sea when each channel is within this of the page's sea colour (of 255). */
/** The longest the load script runs, ms: the view is set and the page left to settle (`load`). */
const LOAD_MOST_MS = 90e3;
/** The share of the pixels at the sharpest level from which a frame is all sharp. */
const SHARP_SHARE = 0.999;
const SEA_TOLERANCE = 14;
/** A run of columns that is this share sea or more is a blue band. */
const BAND_SHARE = 0.9;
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
    close: () => call('DELETE', `/session/${id}`, null, 60e3).then(() => log('session deleted'), e => log(`DELETE failed: ${e.message}`)),
  };
}

/** The headless browser of this machine (page.mjs `launch`), on a phone-sized screen, served the built page's folder. */
async function localBackend(distDir) {
  const { launch, serve, site } = await import('./page.mjs');
  process.env.LOOK_DIST = distDir;
  const { copyFileSync } = await import('node:fs');
  copyFileSync(join(distDir, 'index.html'), join(site('device'), 'index.html')); // the page without the picture tool's hooks, as shipped
  const { server, url } = await serve(), browser = await launch();
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, userAgent: 'Mozilla/5.0 (iPhone; local)' })).newPage();
  return {
    device: { deviceName: 'local headless browser', platformVersion: '' }, site: `${url}/device/`,
    navigate: u => page.goto(u),
    exec: (script, a = []) => page.evaluate(([s, x]) => new Function(s).apply(null, x), [script, a]),
    shot: () => page.screenshot(),
    close: async () => { await browser.close(); server.close(); },
  };
}

// ---------------------------------------------------------------- what runs in the page

/** Installed in the page (stringified): `window.__dev`. `view` sets the camera, `run` plays fingers while it logs every
 * animation frame, `result` returns the log. Fingers are PointerEvents on the map's canvas, sent by a timer from the
 * clock (a thread that is busy sends them late, as a finger's samples wait), the frames logged from `requestAnimationFrame`. */
function lib() {
  const e = window.__ew, m = e.map, st = m.st, cv = document.getElementById('cv');
  // (A synthetic pointer is no active pointer of the browser: it cannot be captured.)
  cv.setPointerCapture = () => {}; cv.releasePointerCapture = () => {};
  const D = window.__dev = { errors: [], last: null };
  window.addEventListener('error', ev => D.errors.push(String(ev.message)));
  const rectOf = () => { const r = cv.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
  D.info = () => {
    const gl = document.createElement('canvas').getContext('webgl2'), x = gl && gl.getExtension('WEBGL_debug_renderer_info');
    const c = document.createElement('canvas').getContext('2d');
    c.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--sea').trim();
    return { ua: navigator.userAgent, innerW: innerWidth, innerH: innerHeight, dpr: devicePixelRatio, rect: rectOf(), cellM: e.world.meta.cell_m, squares: [st.w, st.h],
      fitS: st.fitScale(), gl: gl ? gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : 'none', sea: c.fillStyle.match(/[0-9a-f]{2}/gi).map(h => parseInt(h, 16)),
      longtask: typeof PerformanceObserver !== 'undefined' && (PerformanceObserver.supportedEntryTypes || []).includes('longtask') };
  };
  // A square of open land whose tall crowns (a kind 3 m or more high) cover about half the ground: crowns with gaps between.
  D.findForest = () => {
    const { K, TABLE_ROW } = e.layout, mt = e.world.meta, c = e.live.cells, rows = c.rows;
    let best = null;
    for (let y = 0; y < mt.h; y++) for (let x = 0; x < mt.w; x++) {
      const base = c.of[y * mt.w + x] * c.len;
      if (rows[base + TABLE_ROW.land] < 0.99) continue;
      let tall = 0;
      for (let k = 0; k < c.kinds; k++) {
        const o = base + c.kindsAt + k * mt.tiles.kind_row;
        if (rows[o + K.root] >= 0 && rows[o + K.kg] > 0 && rows[o + K.height] >= 3) tall += rows[o + K.cover];
      }
      const score = Math.abs(tall - 0.5);
      if (tall > 0.25 && (!best || score < best.score)) best = { x: x + 0.5, y: y + 0.5, tall, score };
    }
    return best;
  };
  D.view = (x, y, mpp) => {
    const s = e.world.meta.cell_m / mpp;
    st.cam = { s, ox: cv.clientWidth / 2 - x * s, oy: cv.clientHeight / 2 - y * s }; st.fitted = false; m.invalidate();
    return s;
  };
  D.state = () => ({ settled: m.settled(), coming: st.land?.tiles?.toCome?.() ?? -1, s: st.cam.s, programs: m.programsMade() });
  D.run = spec => {
    D.last = null;
    const L = { t: [], s: [], ox: [], oy: [], fx: [], fy: [], fs: [], comp: [], unc: [], soft: [[], [], [], []], set: [], why: [], live: [], unlaid: [], churn: [], jobs: [], fences: [], book: [] };
    const long = [];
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
    const tick = () => {
      const t = performance.now() - t0;
      late = Math.max(late, t - due); due = t + 8;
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
      const cam = st.cam, composed = e.composed();
      // (What the screen shows changes only when a frame is composed: the cover is read then, not at every animation frame.)
      if (composed !== readAt) { read = e.reads(); readAt = composed; }
      L.t.push(ts - t0); L.s.push(cam.s); L.ox.push(cam.ox); L.oy.push(cam.oy); L.fx.push(finger.x); L.fy.push(finger.y); L.fs.push(finger.spread);
      const px = read.softPx, all = px.reduce((a, b) => a + b, 0) || 1;
      L.comp.push(composed); L.unc.push(read.uncoveredPx); px.forEach((v, i) => L.soft[i].push(v / all)); { const why = e.map.unsettled(); L.set.push(why.length ? 0 : 1); L.why.push(why.join('+')); L.live.push(st.live.waiting.join('+')); L.unlaid.push(st.live.waiting.includes('signs laid out') ? e.unlaid() : ''); L.churn.push(e.churn()); }
      L.jobs.push(read.sums.jobs.reduce((a, b) => a + b, 0)); L.fences.push(read.sums.fences); L.book.push(e.book());
      if (spec.until && !over && e.map.settled() && e.map.programsMade()) spec.ms = ts - t0;
      if (over && ts - t0 > spec.ms + 50) { D.last = { L, long, late, slow: st.gpu.slow.splice(0).map(s => ({ ...s, at: s.at - t0 })).filter(s => s.at >= 0), looks: st.gpu.slowLooks.splice(0).map(s => ({ ...s, at: s.at - t0 })).filter(s => s.at >= 0), programs: e.programs().map(p => ({ ...p, at: p.at - t0 })), sent, epoch, ms: spec.ms, months: e.between.frames - months0 }; return; }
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
  /** The world plays at `rate` months a second (the page's gear 25 % blends over the time since the last frame, its worker held to that rate), or is held again (null). */
  D.play = rate => {
    if (rate === null) { e.hold(true); e.setGear(0); return; }
    e.setGear(1); e.hold(false); e.live.gear({ rate, share: null });
  };
  D.result = () => D.last;
  D.stamp = () => Date.now();
}

// ---------------------------------------------------------------- the scripts

/** The scripts as strokes of fingers (css px of the map, ms from the script's start) and phases to report on. A finger
 * cannot cross more than the screen: a long pan or a large zoom is a chain of strokes, each lifted and put down again. */
function scripts(info) {
  const { w, h } = info.rect, cx = w / 2, cy = h / 2, sClose = info.cellM / CLOSE_MPP, ratio = sClose / info.fitS;
  const pans = (t0, ms, px, dir) => {
    const n = Math.ceil(px / (STROKE_SHARE * h)), len = px / n, out = [];
    for (let i = 0; i < n; i++) out.push({ kind: 'pan', t0: t0 + (ms / n) * i, t1: t0 + (ms / n) * (i + 1), from: [cx, cy + dir * len / 2], to: [cx, cy - dir * len / 2] });
    return out;
  };
  const pinches = (t0, ms, inward) => {
    const n = Math.ceil(Math.log(ratio) / Math.log(PINCH_FACTOR)), f = Math.pow(ratio, 1 / n), wide = PINCH_SPREAD * w, out = [];
    for (let i = 0; i < n; i++) {
      const [a, b] = [t0 + (ms / n) * i, t0 + (ms / n) * (i + 1)];
      out.push(inward ? { kind: 'pinch', t0: a, t1: b, cx, cy, spread0: wide / f, spread1: wide } : { kind: 'pinch', t0: a, t1: b, cx, cy, spread0: wide, spread1: wide / f });
    }
    return out;
  };
  const L = LEAD_MS;
  return {
    load: { about: 'the view set at the close view and the page left to settle: the log starts with the set and runs to settled (no finger, no screenshot)', mpp: CLOSE_MPP, ms: LOAD_MOST_MS, until: true, strokes: [], phases: [] },
    a: { about: 'close view, fling pan 1500 css px in 0.5 s, rest 2 s, fling back', mpp: CLOSE_MPP, ms: L + 4000,
      strokes: [...pans(L, 500, 1500, 1), ...pans(L + 2500, 500, 1500, -1)],
      phases: [['fling1', L, L + 500, 1], ['rest1', L + 500, L + 2500, 0], ['fling2', L + 2500, L + 3000, 1], ['rest2', L + 3000, L + 4000, 0]] },
    b: { about: 'pinch out from 0.05 m/px to the whole island in 1.5 s, rest 2 s, pinch back in 1.5 s, rest 3 s', mpp: CLOSE_MPP, ms: L + 8000,
      strokes: [...pinches(L, 1500, false), ...pinches(L + 3500, 1500, true)],
      phases: [['pinch_out', L, L + 1500, 1], ['rest_far', L + 1500, L + 3500, 0], ['pinch_in', L + 3500, L + 5000, 1], ['rest_close', L + 5000, L + 8000, 0]] },
    c: { about: 'slow pan at 300 css px/s for 4 s, then 1 s rest', mpp: CLOSE_MPP, ms: L + 5000,
      strokes: pans(L, 4000, 1200, 1), phases: [['slow_pan', L, L + 4000, 1], ['rest', L + 4000, L + 5000, 0]] },
    d: { about: `the world plays a month every ${PLAY_MONTH_S} s (gear 25 %, paced at the least rate) while the view pans at 300 css px/s for 8 s, then 2 s rest`, mpp: CLOSE_MPP, ms: L + 10000, play: 1 / PLAY_MONTH_S,
      strokes: pans(L, 8000, 2400, 1), phases: [['slow_pan', L, L + 8000, 1], ['rest', L + 8000, L + 10000, 0]] },
  };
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
    if (v.ew && v.world && v.tiles) return v;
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
  return e ? { ew: 1, world: !!e.world, tiles: !!(e.land && e.land.tiles && e.land.tiles.rock), msg: msg && !msg.hidden ? msg.textContent.slice(0, 200) : '' } : { ew: 0 };`;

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

/** The share of a screenshot's map box that is the page's sea colour, and the widest run of columns that is sea (share of
 * the box's width). ffmpeg crops the box and gives raw pixels. */
function seaShare(file, box, sea) {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `crop=${box.w}:${box.h}:${box.x}:${box.y}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 30 });
  const col = new Uint32Array(box.w); let n = 0;
  for (let y = 0; y < box.h; y++) for (let x = 0; x < box.w; x++) {
    const i = 3 * (y * box.w + x);
    if (Math.abs(raw[i] - sea[0]) <= SEA_TOLERANCE && Math.abs(raw[i + 1] - sea[1]) <= SEA_TOLERANCE && Math.abs(raw[i + 2] - sea[2]) <= SEA_TOLERANCE) { n++; col[x]++; }
  }
  let run = 0, best = 0;
  for (let x = 0; x < box.w; x++) { run = col[x] >= BAND_SHARE * box.h ? run + 1 : 0; best = Math.max(best, run); }
  return { sea: n / (box.w * box.h), band: best / box.w };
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

/** The compile bench (compile.mjs) on a phone, or with `--local` on this machine's browser. */
async function compileRun(o, out) {
  const be = o.local === 'yes' ? await localBackend(join(ROOT, 'web/dist')) : await hubBackend(o.device ? [o.device] : o.devices ? o.devices.split(',') : DEVICES, o.os, o.device);
  const deadline = setTimeout(async () => { log('run time is up: ending the session'); await be.close(); process.exit(2); }, RUN_MOST_MS);
  const onSignal = async () => { await be.close(); process.exit(130); };
  process.on('SIGINT', onSignal); process.on('SIGTERM', onSignal);
  try {
    await compileBench(be, { push, bytes: BYTES, log, sleep, out, budgetS: +(o.budget ?? BUDGET_S), parts: o.parts ?? PARTS, heavy: o.heavy ?? HEAVY, page: `${be.site ?? LIVE}compile-blank` });
  } finally {
    clearTimeout(deadline);
    await be.close();
  }
}

async function main() {
  const o = args(), out = resolve(o.out ?? o.analyse ?? join(process.cwd(), 'device-out'));
  if (o.analyse) { // the sea shares, the sheet and the report again from a run's files (`--top Y`: where the viewport begins in the screenshots, px, if the run had no calibration)
    const summary = JSON.parse(readFileSync(join(resolve(o.analyse), 'summary.json'), 'utf8'));
    if (o.top) summary.viewport = { x: 0, y: +o.top, w: summary.shots[0].size.w, h: Math.round(summary.info.rect.h * summary.shots[0].size.w / summary.info.innerW) };
    return analyse(out, summary);
  }
  if (o.compile === 'yes') return compileRun(o, out);
  mkdirSync(join(out, 'shots'), { recursive: true });
  const pageFile = o.page ? resolve(o.page) : null, which = (o.scripts ?? 'a,b,c').split(',').sort((a, b) => (b === 'load') - (a === 'load')), wantShots = o['no-shots'] !== 'yes';
  const distDir = pageFile ? dirname(pageFile) : join(ROOT, 'web/dist');

  // the owner's world
  let snap = o.world && resolve(o.world);
  if (!snap) {
    const dir = join(out, 'world'), ew = process.env.EW ?? join(process.env.CARGO_TARGET_DIR ?? join(ROOT, 'target'), 'fast/ew');
    if (!existsSync(dir) || !readdirSync(dir).some(f => /^snap_.*\.bin\.gz$/.test(f))) {
      mkdirSync(dir, { recursive: true });
      log(`making the world with ${ew}`);
      execFileSync(ew, ['run', '--seed', '1', '--size', '32', '--band', '20,65', '--roster', '--fauna-year', '10', '--years', '20', '--out', dir], { stdio: ['ignore', 'ignore', 'inherit'] });
    }
    snap = join(dir, readdirSync(dir).filter(f => /^snap_.*\.bin\.gz$/.test(f)).sort().pop());
  }
  const worldBytes = readFileSync(snap), pageBytes = pageFile && readFileSync(pageFile);
  log(`world ${snap} ${(worldBytes.length / 1e6).toFixed(2)} MB${pageFile ? `, page ${pageFile} ${(pageBytes.length / 1e6).toFixed(2)} MB` : ', live page'}`);

  const be = o.local === 'yes' ? await localBackend(distDir) : await hubBackend(o.device ? [o.device] : o.devices ? o.devices.split(',') : DEVICES, o.os, o.device);
  const base = be.site ?? LIVE, deadline = setTimeout(async () => { log('run time is up: ending the session'); await be.close(); process.exit(2); }, RUN_MOST_MS);
  const onSignal = async () => { await be.close(); process.exit(130); };
  process.on('SIGINT', onSignal); process.on('SIGTERM', onSignal);
  const summary = { when: new Date().toISOString(), mode: pageFile ? `page ${pageFile}` : 'live page, as deployed', device: be.device, snapshot: snap, scripts: {} };
  let failure = null;
  try {
    // 1. the live page with no world to make (it would grow one of its own on the phone), to replace by the page to run
    await be.navigate(`${base}index.html?f=none`);
    const ua = await be.exec('return navigator.userAgent');
    summary.ua = ua; log(`page open on ${ua}`);
    if (o.local !== 'yes' && !/iPhone/.test(ua)) throw new Error(`not an iPhone: ${ua}`);

    // 2. the world as a blob; the page to run, with the picture tool's hooks, from the live site's address
    await push(be, 'world', worldBytes);
    const blob = await be.exec(BLOB_SCRIPT, ['world', 'application/gzip']);
    log(`world pushed (${blob})`);
    const hookText = HOOKS, end = SCRIPT_END;
    if (pageFile) {
      await push(be, 'page', pageBytes);
      log('page pushed');
    }
    const boot = `${BYTES} const [blob, base, hookText, end, fromPush] = arguments;
      (fromPush ? new Blob(bytes('page')).text() : fetch(base + 'index.html').then(r => r.text())).then(text => {
        const at = text.lastIndexOf(end);
        if (at < 0) throw new Error('no script end in the page');
        if (!text.includes('window.__ew = ')) text = text.slice(0, at) + hookText + text.slice(at);
        text = text.replace('<head>', '<head><base href="' + base + '"><script>window.__errs = []; addEventListener("error", e => __errs.push(e.message + " @" + e.lineno + ":" + e.colno)); addEventListener("unhandledrejection", e => __errs.push("rejected: " + e.reason));</script>');
        history.replaceState(null, '', base + '?world=' + encodeURIComponent(blob));
        document.open(); document.write(text); document.close();
      }).catch(e => { window.__bootError = String(e); });
      return 1;`;
    await be.exec(boot, [blob, base, hookText, end, !!pageFile]);
    const opened = await waitOpen(be);
    log(`world open ${JSON.stringify(opened)}`);
    await be.exec(`return (${lib})()`);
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
    const all = scripts(info), shots = [];
    for (const key of which) {
      const sc = all[key], t0 = Date.now();
      if (!sc.until) await be.exec('window.__dev.view(arguments[0], arguments[1], arguments[2])', [forest.x, forest.y, sc.mpp]);
      const settled = sc.until ? false : await waitFor(be, `view ${key} settles`, 'return window.__dev.state()', v => v.settled && v.programs, +(o.settle ?? SETTLE_MOST_MS / 1000) * 1000).then(() => true, () => false);
      if (!sc.until) log(`script ${key}: view ${settled ? 'settled' : 'not settled'} after ${((Date.now() - t0) / 1000).toFixed(0)} s`);
      const sync = []; // the page's clock against this one
      for (let i = 0; i < 3; i++) { const a = Date.now(), d = await be.exec('return window.__dev.stamp()'), b = Date.now(); sync.push({ rtt: b - a, offset: d - (a + b) / 2 }); }
      const clock = sync.sort((x, y) => x.rtt - y.rtt)[0];
      if (sc.play) await be.exec('window.__dev.play(arguments[0])', [sc.play]);
      const sent = Date.now(), { epoch } = await be.exec('return window.__dev.run(arguments[0])', [{ strokes: sc.strokes, ms: sc.ms, until: sc.until, view: sc.until ? [forest.x, forest.y, sc.mpp] : undefined }]);
      const startNode = epoch - clock.offset; // when the script began, on this machine's clock
      log(`script ${key} started (${sc.about}); the hub took ${Date.now() - sent} ms to answer`);
      const mine = [];
      while (wantShots && !sc.until && Date.now() < startNode + sc.ms + 500) {
        const a = Date.now(), png = await be.shot().catch(e => { log(`screenshot failed: ${String(e.message).slice(0, 120)}`); return null; }), b = Date.now();
        if (!png) { await sleep(500); continue; }
        const file = join(out, 'shots', `${String(shots.length + 1).padStart(3, '0')}_${key}.png`);
        writeFileSync(file, png);
        const rec = { file, script: key, from: a - startNode, to: b - startNode, size: pngSize(png) };
        mine.push(rec); shots.push(rec);
      }
      const wait = sc.until ? 0 : startNode + sc.ms + 800 - Date.now();
      if (wait > 0) await sleep(wait);
      const res = await waitFor(be, `script ${key} result`, 'return window.__dev.result()', v => !!v, sc.until ? sc.ms + 20e3 : 20e3);
      if (sc.play) await be.exec('window.__dev.play(null)');
      writeFileSync(join(out, `log_${key}.json`), JSON.stringify(res));
      // (The statistics are made from the log's files, `analyse`, so a run can be read again.)
      summary.scripts[key] = { about: sc.about, settledAtStart: settled, clock, pointerEvents: res.sent, months: res.months, worstTimerLateMs: res.late, slowSubmits: res.slow.length ? res.slow : undefined, slowLooks: res.looks.length ? res.looks : undefined, programs: res.programs.length ? res.programs : undefined, longTasks: res.long.length ? res.long : undefined,
        phases: Object.fromEntries(sc.phases.map(([n, a, b, mv]) => [n, { moving: !!mv, from: a, ms: b - a }])), load: sc.until || undefined, shots: mine };
      log(`script ${key}: worst gap ${stats(res.L, [[0, res.ms + 50]]).worstGapMs.toFixed(0)} ms, ${mine.length} screenshots`);
    }
    summary.pageErrors = await be.exec('return window.__dev.errors');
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

/** The names of the columns of the log's `book` (page.mjs `book`): jobs sent by kind (cost.ts `BOOK.jobs`), then ms of composing
 * ms of making programs on the page's thread, then the ms the thread spent making and sending a job of each kind (cost.ts `BOOK.sendMs`), then the work the jobs held (`BOOK.units`), then the ms of the parts of drawing a plate (`BOOK.plateParts`), then what a ground job wrote for the first time (`BOOK.groundFirst`), then the ms of the parts of a draw of the live map's bindings (`BOOK.landParts`), then the frames a plate in hand was refused and why (`BOOK.refused`), then the ms of a month's frame, whole and by parts (`BOOK.month`). */
const BOOK_COLUMNS = ['plate', 'ground', 'detail', 'readback', 'program', 'beat', 'animals', 'compose ms', 'programs ms', 'send plate ms', 'send ground ms', 'send detail ms', 'send readback ms', 'send program ms', 'send beat ms', 'send animals ms', 'plate px', 'ground bytes', 'detail bytes', 'beat px', 'animals bytes', 'month squares', 'plate begin ms', 'plate page ms', 'plate ground ms', 'plate cover ms', 'ground first band', 'ground first layer', 'ground first depth', 'land table ms', 'land flows ms', 'land rock ms', 'land wind ms', 'land felling ms', 'land fire ms', 'land under ms', 'plate refused programs', 'plate refused data', 'plate refused begin', 'world frames', 'month steps ms', 'month land ms', 'month tiles ms', 'month cover ms', 'month creatures ms', 'month herds ms', 'month treks ms', 'month cover write ms', 'month flows build ms', 'month flood build ms', 'map draw ms', 'gpu submit ms','frames in flight', 'card behind ms', 'fence age ms', 'frame look ms', 'frame plan ms', 'frame commit ms', 'beat binds ms', 'beat timer ms', 'beat scratch ms', 'beat still ms', 'beat copy ms', 'step table ms', 'step table both ms', 'step cover make ms', 'step cover copy ms', 'step cover lay ms', 'step cover half ms','step takers ms','draw calls','plates instances','members instances','signs instances','cover generations','cover generation bytes','cover generation kinds','land generations','land generation bytes'];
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

/** Sea shares of the screenshots, the contact sheet, the JSON summary and the text report. */
function analyse(out, summary) {
  mkdirSync(join(out, 'shots'), { recursive: true });
  for (const [key, sc] of Object.entries(summary.scripts)) {
    const { L } = JSON.parse(readFileSync(join(out, `log_${key}.json`), 'utf8'));
    if (sc.load) Object.assign(sc, loadOf(L));
    const phases = Object.values(sc.phases), range = p => [p.from, p.from + p.ms], most = Math.max(...phases.map(p => p.from + p.ms));
    sc.whole = stats(L, [[0, most + 50]]);
    sc.moving = stats(L, phases.filter(p => p.moving).map(range)); sc.rest = stats(L, phases.filter(p => !p.moving).map(range));
    for (const p of phases) Object.assign(p, stats(L, [range(p)]));
    sc.worstGaps = worstGaps(L);
  }
  const info = summary.info, shots = summary.shots ?? [], vp = summary.viewport ?? (summary.calib ? viewportIn(summary.calib) : null);
  summary.viewport = vp;
  for (const s of shots) {
    const k = vp ? vp.w / info.innerW : s.size.w / info.innerW, o = vp ?? { x: 0, y: 0 };
    const box = { x: Math.round(o.x + info.rect.x * k), y: Math.round(o.y + info.rect.y * k), w: Math.round(info.rect.w * k), h: Math.round(info.rect.h * k) };
    s.box = box; Object.assign(s, seaShare(s.file, box, info.sea));
    const sc = summary.scripts[s.script], mid = (s.from + s.to) / 2;
    s.phase = (sc && Object.entries(sc.phases).find(([, p]) => mid >= p.from && mid < p.from + p.ms)?.[0]) ?? (mid > 0 ? 'after' : 'lead');
    s.at = mid / 1000;
  }
  // the contact sheet: each screenshot cropped to the map, labelled script, seconds, phase and sea share
  const cells = [];
  shots.forEach((s, i) => {
    const small = join(out, 'shots', `cell_${String(i + 1).padStart(3, '0')}.jpg`), text = `${s.script} ${s.at.toFixed(1)}s ${s.phase} sea ${(100 * s.sea).toFixed(0)}pc`;
    const crop = `crop=${s.box.w}:${s.box.h}:${s.box.x}:${s.box.y},scale=220:-1`;
    try { execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', s.file, '-vf', `${crop},drawtext=text='${text}':x=4:y=4:fontsize=13:fontcolor=white:box=1:boxcolor=black@0.6`, small]); }
    catch { execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', s.file, '-vf', crop, small]); }
    cells.push(small);
  });
  if (cells.length) {
    const cols = Math.min(8, cells.length), rows = Math.ceil(cells.length / cols);
    writeFileSync(join(out, 'cells.txt'), cells.map(c => `file '${c}'\nduration 1`).join('\n') + '\n');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', join(out, 'cells.txt'), '-vf', `tile=${cols}x${rows}:padding=4:color=gray`, '-frames:v', '1', join(out, 'sheet.jpg')]);
  }
  writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 1));
  const f = (x, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : '-');
  const lines = [`device: ${summary.device?.deviceName ?? summary.device?.['appium:deviceName'] ?? '?'} ${summary.device?.platformVersion ?? ''}`, `ua: ${summary.ua}`, `place: ${JSON.stringify(summary.place)} squares, ${CLOSE_MPP} m/css px`, `gpu: ${info.gl}; screen ${info.innerW}x${info.innerH} css px, dpr ${info.dpr}; page: ${summary.mode}`,
    `sea colour ${info.sea.join(',')}, tolerance ${SEA_TOLERANCE}; band = widest run of columns that are >= ${100 * BAND_SHARE}% sea`, ''];
  for (const [key, sc] of Object.entries(summary.scripts)) {
    if (sc.loadMs) lines.push(`script ${key}: ${sc.about}`, `  to first picture ${f(sc.loadMs.firstPicture / 1000)} s, to all sharp ${f(sc.loadMs.allSharp / 1000)} s, to settled ${f(sc.loadMs.settled / 1000)} s${sc.loadMs.didSettle ? '' : ' (not settled: the time ran out)'}; worst timer lateness ${f(sc.worstTimerLateMs, 0)} ms`);
    else lines.push(`script ${key}: ${sc.about}`, `  view settled at start: ${sc.settledAtStart}; pointer events ${sc.pointerEvents}${sc.months === undefined ? '' : `; months played ${sc.months}`}; worst timer lateness ${f(sc.worstTimerLateMs, 0)} ms`);
    for (const [n, p] of [['whole', sc.whole], ['moving', sc.moving], ['at rest', sc.rest], ...Object.entries(sc.phases)]) {
      lines.push(`  ${n.padEnd(11)} ${f(p.fps)} fps, ${p.frames} frames, worst gap ${f(p.worstGapMs, 0)} ms, gaps >50/100/250/500: ${GAPS.map(g => p.over[`gap>${g}`]).join('/')}; composed ${f(p.composedFps)} fps, worst gap between ${f(p.worstComposedGapMs, 0)} ms; uncovered in ${p.framesUncovered} frames (most ${p.uncoveredPxMost} px); soft 0/1/2/3+ levels ${p.softShare.map(v => f(100 * v, 0)).join('/')} %; settled ${f(100 * p.settledShare, 0)}%${p.unsettledBy ? ` (waits for: ${p.unsettledBy})` : ''}${p.liveWaitsFor ? `; live layer waits for ${p.liveWaitsFor}` : ''}${p.signsNotLaid ? `; signs not laid: ${p.signsNotLaid}` : ''}${p.herdsChanged ? `; herds changed by ${p.herdsChanged}` : ''}; jobs ${f(p.jobsPerS)} a s, fences ${f(p.fencesPerFrame, 2)} a frame`);
    }
    for (const g of sc.worstGaps ?? []) lines.push(`  gap ${f(g.ms, 0)} ms at ${f(g.at / 1000, 2)} s: ${g.what || 'no job, compose or program'}`);
    for (const p of sc.programs ?? []) lines.push(`  program ${p.name} (${p.how}) made ${f(p.made_ms, 0)} ms after its send, page ${f(p.page_ms, 0)} ms, done at ${f(p.at / 1000, 2)} s`);
    for (const s of sc.slowLooks ?? []) lines.push(`  slow look at the fences ${f(s.ms, 0)} ms at ${f(s.at, 0)}; ${s.flight} fences open`);
    for (const s of sc.slowSubmits ?? []) lines.push(`  slow submit ${f(s.ms, 0)} ms at ${f(s.at, 0)}: drew ${s.drew.join(', ') || 'none'}; ${s.calls} draw calls, instances ${Object.entries(s.instances).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}; ${s.flight} frames in flight; textures made in it: ${s.made.join(', ') || 'none'}; first bound without a touch: ${s.first.join(', ') || 'none'}`);
    if (sc.longTasks) lines.push(`  long tasks: ${sc.longTasks.length}, longest ${f(Math.max(...sc.longTasks.map(x => x[1])), 0)} ms`);
    lines.push('  screenshots (index, time s, phase, sea share %, blue band % of width):');
    for (const s of shots.filter(x => x.script === key)) lines.push(`    #${shots.indexOf(s) + 1} ${f(s.at)} s ${s.phase}: sea ${f(100 * s.sea)}%, band ${f(100 * s.band, 0)}%`);
  }
  const all = Object.values(summary.scripts).map(sc => sc.whole);
  lines.push('', `frames with uncovered pixels: ${all.reduce((n, p) => n + p.framesUncovered, 0)} of ${all.reduce((n, p) => n + p.frames, 0)} (must be 0)`);
  if (summary.pageErrors?.length) lines.push('', `page errors: ${summary.pageErrors.join(' | ')}`);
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
