// Run against an explicitly selected built page and saved world; output is a self-contained measurement record.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import os from 'node:os';
import * as P from '../page.mjs';

const [dist, world, output, ...flags] = process.argv.slice(2);
if (!dist || !world || !output || flags.some(flag => flag !== '--season')) throw new Error('usage: node run.mjs DIST WORLD_UNDER_OUT_LOOK OUTPUT.json [--season]');
process.env.LOOK_DIST = resolve(dist);
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const stats = values => {
  const a = values.filter(Number.isFinite).sort((x, y) => x - y);
  return { count: a.length, median: a.length ? a[Math.ceil(a.length * .5) - 1] : null, p95: a.length ? a[Math.ceil(a.length * .95) - 1] : null, worst: a.length ? a.at(-1) : null };
};
const init = () => {
  const rec = window.__perf = { phase: 'startup', frames: {}, tiles: {}, workerBytes: {}, heapBytes: {}, gpuAccountedBytes: {}, firstCoveredMs: null, presentations: {} };
  let last = null, lastPresentation = null, composed = -1;
  function tick(t) {
    const phase = rec.phase;
    if (last !== null) (rec.frames[phase] ??= []).push(t - last);
    last = t;
    try {
      const e = window.__ew, map = e?.map;
      if (map?.st?.gpu) {
        const memory = map.st.gpu.memory().reduce((sum, [, bytes]) => sum + bytes, 0);
        if (Number.isFinite(memory)) rec.gpuAccountedBytes[phase] = Math.max(rec.gpuAccountedBytes[phase] ?? 0, memory);
      }
      const current = map?.st?.composed;
      if (Number.isFinite(current) && current !== composed) {
        if (lastPresentation !== null) (rec.presentations[phase] ??= []).push(t - lastPresentation);
        lastPresentation = t; composed = current;
      }
      if (rec.firstCoveredMs === null && e?.world && current > 0 && map.cover().uncoveredPx === 0) rec.firstCoveredMs = performance.now();
    } catch {} // Hooks and map state become available asynchronously.
    if (performance.memory) rec.heapBytes[phase] = Math.max(rec.heapBytes[phase] ?? 0, performance.memory.usedJSHeapSize);
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  const NativeWorker = window.Worker;
  window.Worker = class extends NativeWorker {
    constructor(...args) {
      super(...args);
      this.addEventListener('message', ({ data }) => {
        if (data?.kind === 'tile' && Number.isFinite(data.ms)) (rec.tiles[rec.phase] ??= []).push(data.ms);
        if (Number.isFinite(data?.memory)) rec.workerBytes[rec.phase] = Math.max(rec.workerBytes[rec.phase] ?? 0, data.memory);
      });
    }
  };
};
const site = `landscape-perf-${process.pid}`;
P.site(site);
const { server, url } = await P.serve();
const browser = await P.launch();
// Report load stalls while the look tool retains page errors.
const monitor = setInterval(() => {
  console.log(`waiting: ${Math.round(process.uptime())} s elapsed; browser pages ${browser.contexts().reduce((n, c) => n + c.pages().length, 0)}`);
}, 30000);
try {
  const t0 = Date.now();
  const page = await P.open(browser, url, site, world, { px: 400, scale: 1, months: 0, init });
  const openedMs = Date.now() - t0;
  console.log(`world opened: ${openedMs} ms`);
  const readyMs = await P.settle(page);
  if (readyMs < 0) throw new Error('startup map did not settle');
  const startupMs = Date.now() - t0;
  console.log(`first settled map: ${startupMs} ms`);
  await page.evaluate(() => { window.__perf.phase = 'motion'; });
  const box = await page.locator('#cv').boundingBox();
  if (!box) throw new Error('map canvas has no bounds');
  const startX = box.x + box.width * .4, y = box.y + box.height * .5;
  const motionStart = Date.now();
  await page.mouse.move(startX, y); await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(startX + i * 4, y, { steps: 1 });
  await page.mouse.up();
  await page.mouse.wheel(0, -120);
  const motionMs = Date.now() - motionStart;
  await page.evaluate(() => { window.__perf.phase = 'recovery'; });
  const recoveryMs = await P.settle(page);
  if (recoveryMs < 0) throw new Error('map did not recover');
  await page.evaluate(() => { window.__perf.phase = 'month'; });
  const monthStart = Date.now();
  const stepMonths = flags.includes('--season') ? await page.evaluate(() => window.__ew.seasonMonths()) : 1;
  await P.step(page, stepMonths);
  const monthStepMs = Date.now() - monthStart;
  const monthSettleWaitMs = await P.settle(page);
  if (monthSettleWaitMs < 0) throw new Error('month did not settle');
  const monthSettledMs = Date.now() - monthStart;
  const raw = await page.evaluate(() => ({ ...window.__perf, programs: window.__ew.programs(), renderer: (() => { const gl = document.createElement('canvas').getContext('webgl2'), e = gl?.getExtension('WEBGL_debug_renderer_info'); return gl?.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? null; })() }));
  const result = { schema: 1, recordedAt: new Date().toISOString(), build: { path: resolve(dist), indexSha256: hash(resolve(dist, 'index.html')), wasmSha256: hash(resolve(dist, 'ew.wasm')) }, world: { path: world, sha256: hash(resolve(P.OUT, world)) }, environment: { hostname: os.hostname(), platform: os.platform(), release: os.release(), arch: os.arch(), cpu: os.cpus()[0]?.model, cores: os.cpus().length, totalMemory: os.totalmem(), renderer: raw.renderer, gallivmPerf: process.env.GALLIVM_PERF ?? null, browser: browser.version(), viewport: [400, 400], scale: 1 }, stepMonths, timingsMs: { opened: openedMs, firstCoveredMap: raw.firstCoveredMs, firstSettledMap: startupMs, motion: motionMs, recovery: recoveryMs, monthStep: monthStepMs, monthSettled: monthSettledMs }, frameGapMs: Object.fromEntries(Object.entries(raw.frames).map(([k, v]) => [k, stats(v)])), presentationGapMs: Object.fromEntries(Object.entries(raw.presentations).map(([k, v]) => [k, stats(v)])), tileWorkerMs: Object.fromEntries(Object.entries(raw.tiles).map(([k, v]) => [k, stats(v)])), memory: { workerWasmBufferPeakBytes: raw.workerBytes, mainJsHeapUsedPeakBytes: raw.heapBytes, gpuAccountedEstimateBytes: raw.gpuAccountedBytes, physicalGpuBytes: null }, programs: raw.programs, samples: { frames: raw.frames, presentations: raw.presentations, tileWorker: raw.tiles }, errors: page.errors };
  mkdirSync(dirname(resolve(output)), { recursive: true });
  writeFileSync(output, JSON.stringify(result, null, 2) + '\n');
  console.log(`wrote ${output}`);
  if (result.errors.length) process.exitCode = 1;
} finally { clearInterval(monitor); await browser.close(); server.close(); }
