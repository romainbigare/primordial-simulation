// Run the existing map integrity checks on supplied snapshots, one GL page at a time.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import * as P from './page.mjs';
import { lab, MIDDLE } from './lab.mjs';
import { costShaders, counts } from './cost.mjs';
import { spawnSync } from 'node:child_process';
import { STEPPER } from './gesture.mjs';
import { CLOCK } from './clock.mjs';
import { half } from './half.mjs';
import { ladder } from './ladder.mjs';
import { trees } from './trees.mjs';
import { month } from './month.mjs';

const [outArg, mountainArg, coveArg, forestArg] = process.argv.slice(2);
if (!outArg || !mountainArg || !coveArg || !forestArg) throw Error('integrity OUT MOUNTAIN COVE FOREST');
const allowed = new Set(['ladder', 'half', 'trees', 'month', 'season', 'cost', 'fit']);
const requested = new Set((process.env.LOOK_INTEGRITY_CHECKS ?? 'ladder,half,trees,month,season,cost,fit').split(','));
for (const name of requested) if (!allowed.has(name)) throw Error(`Unknown integrity check: ${name}`);
const siteName = process.env.LOOK_INTEGRITY_SITE ?? 'integrity-site';
if (!/^[a-z0-9-]+$/.test(siteName)) throw Error('Invalid integrity site name');
const out = resolve(outArg), givenName = `${siteName}-given`, given = join(P.OUT, givenName);
mkdirSync(out, { recursive: true }); mkdirSync(given, { recursive: true });
const copy = (path, name) => { copyFileSync(resolve(path), join(given, name)); return `${givenName}/${name}`; };
const mountain = copy(mountainArg, 'mountain.bin.gz'), cove = copy(coveArg, 'cove.bin.gz'), forest = copy(forestArg, 'forest.bin.gz');
P.site(siteName);
const { server, url } = await P.serve(), browser = await P.launch(), laboratory = await lab(browser), s = { server, url, browser, lab: laboratory, browsers: { site: browser } };
const scene = (name, at) => ({ name, at, views: [1] });
const meadow = scene('meadow', [14.439, 24.365]), wooded = scene('woodland', [14.867, 25.032]), shore = scene('shore', [15.28125, 18.46875]);
const doc = { worlds: { mountain, cove, forest }, checks: {}, errors: [] };
const say = (...args) => console.log(...args);
const reusePage = await P.open(browser, url, siteName, mountain, { px: 400, months: 0, init: `${CLOCK}\n${STEPPER}` });
let openWorld = mountain;
async function useWorld(world) { if (openWorld !== world) { await P.reopen(reusePage, `${url}/${world}`, 0); openWorld = world; } }
async function run(name, fn) {
  if (!requested.has(name)) return;
  const t = Date.now(); console.log(`START ${name}`);
  try { const value = await fn(); doc.checks[name] = { value: value ?? null, seconds: (Date.now() - t) / 1000 }; }
  catch (error) { doc.checks[name] = { error: String(error), seconds: (Date.now() - t) / 1000 }; doc.errors.push(`${name}: ${error}`); console.error(name, error); }
  finally {
    for (const context of browser.contexts()) if (!context.pages().includes(laboratory) && !context.pages().includes(reusePage)) await context.close();
    writeFileSync(join(out, 'integrity.json'), JSON.stringify(doc, null, 2) + '\n');
  }
  if (!browser.isConnected()) throw Error('Integrity browser closed before the remaining checks');
}
try {
  await run('trees', async () => {
    await useWorld(forest);
    const scene = { name: 'tropical-forest', at: [15.5, 23.5] };
    await trees(join(out, 'trees'), { world: { step: 0 }, scenes: [scene], flags: { views: '0.3' }, px: 400, s, at: forest, say, reusePage });
    const rows = JSON.parse(readFileSync(join(out, 'trees', 'trees.json'), 'utf8'));
    const outside = rows.reduce((sum, r) => sum + r.trees.filter(t => {
      const sh = r.shape, dx = t.x - sh.x, dy = t.y - sh.y, c = Math.cos(sh.turn), sn = Math.sin(sh.turn);
      const along = dx * c + dy * sn, cross = -dx * sn + dy * c;
      return Math.hypot(Math.max(Math.abs(along) - Math.max(sh.lengthM - sh.widthM, 0) / 2, 0), cross) > sh.widthM / 2;
    }).length, 0);
    return { status: rows.length && !outside && !reusePage.errors.length ? 'review' : 'fail', queries: rows.length, counts: rows.map(r => r.count), outside, errors: [...reusePage.errors] };
  });
  await run('month', async () => {
    await useWorld(cove);
    await reusePage.evaluate(() => Object.assign(document.getElementById('map').style, { width: '320px', height: '320px' }));
    return month(join(out, 'month'), { at: cove, scenes: [shore], views: () => [2.22], flags: { px: '320' }, say, s, reusePage });
  });
  await run('season', async () => {
    const folder = join(out, 'season'); mkdirSync(folder, { recursive: true });
    await useWorld(mountain);
    const page = reusePage;
    await page.evaluate(() => Object.assign(document.getElementById('map').style, { width: '160px', height: '160px' }));
    let current = Math.round((await P.year(page)) * 12);
    const rows = [];
    for (const target of [10]) {
      const next = current + ((((target - 1 - current) % 12) + 12) % 12 || 12);
      while (current < next) {
        await page.evaluate(() => window.__ew.between.hold(0, 0));
        await P.step(page, 1);
        await page.waitForFunction(() => { const e = window.__ew; return e.map.st.season.turnedFor === e.between.frames; }, null, { timeout: 120000, polling: 100 });
        current++;
      }
      for (const share of [0, 0.4, 0.7, 1]) {
        await P.look(page, { x: meadow.at[0], y: meadow.at[1], mpp: 0.3, share });
        const u = await page.evaluate(() => window.__ew.map.st.season.u());
        const shot = await P.shot(page, join(folder, `month-${target}-share-${share}.png`));
        rows.push({ month: target, share, u, wrong: Math.abs(u - share) > 0.02, waited: shot.waited });
      }
    }
    const result = { world: mountain, tolerance: 0.02, rows, errors: page.errors };
    writeFileSync(join(folder, 'season.json'), JSON.stringify(result, null, 2));
    return rows.every(r => !r.wrong && r.waited >= 0) && !page.errors.length;
  });
  await run('half', async () => {
    await useWorld(mountain);
    await half(join(out, 'half'), { at: mountain, place: wooded.at, flags: { views: '0.98', wait: '30' }, say, s, reusePage });
    const data = JSON.parse(readFileSync(join(out, 'half', 'half.json'), 'utf8'));
    const zeroUncovered = Object.values(data.views).every(v => v.warm >= 0 && v.rows.every(r => r.uncoveredPx === 0));
    return { status: zeroUncovered && !reusePage.errors.length ? 'review' : 'fail', zeroUncovered, errors: [...reusePage.errors] };
  });
  await run('ladder', async () => {
    await useWorld(mountain);
    return ladder(join(out, 'ladder'), { set: { world: 'mountain' }, world: { step: 0 }, scenes: [meadow], flags: { from: '4', crowns: 'no' }, s, at: mountain, say, reusePage });
  });
  await run('cost', async () => {
    const folder = join(out, 'cost'); mkdirSync(folder, { recursive: true });
    const result = { note: 'Diagnostic instrumented shader variants built from current working-tree source; this may differ from the page build. The saved world is unchanged.', passes: {} };
    await reusePage.context().close();
    for (const pass of ['ground']) {
      P.site('integrity-cost', costShaders(pass));
      const page = await P.open(browser, url, 'integrity-cost', mountain, { px: 256, months: 0 });
      await P.look(page, { x: wooded.at[0], y: wooded.at[1], mpp: 1 });
      const shot = await P.shot(page, join(folder, `${pass}-raw.png`));
      const measured = await counts(laboratory, shot.png, MIDDLE, [1, 1, 1]);
      result.passes[pass] = { numbers: measured.numbers, drawn: measured.drawn, waited: shot.waited, errors: page.errors };
      await page.context().close();
    }
    writeFileSync(join(folder, 'cost.json'), JSON.stringify(result, null, 2));
    return { status: Object.values(result.passes).every(p => p.waited >= 0 && !p.errors.length) ? 'recorded' : 'fail', passes: Object.keys(result.passes) };
  });
} finally { await browser.close(); server.close(); }
if (requested.has('fit')) {
  const fit = spawnSync(process.execPath, [resolve(P.ROOT, 'web/look/fit-check.mjs')], { cwd: P.ROOT, encoding: 'utf8', env: process.env });
  writeFileSync(join(out, 'fit.log'), (fit.stdout ?? '') + (fit.stderr ?? ''));
  doc.checks.fit = { status: fit.status, error: fit.error ? String(fit.error) : null };
  if (fit.status !== 0) doc.errors.push(`fit: ${fit.error ?? fit.status}`);
}
writeFileSync(join(out, 'integrity.json'), JSON.stringify(doc, null, 2) + '\n');
console.log(`Integrity results: ${join(out, 'integrity.json')}`);
if (doc.errors.length || Object.values(doc.checks).some(x => x.value === false || x.value?.status === 'fail')) process.exitCode = 1;
