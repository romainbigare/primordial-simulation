// Observe real visible animal interactions in a held world. The page is never given synthetic events.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import * as P from './page.mjs';
import { CLOCK } from './clock.mjs';

const [destination, ...args] = process.argv.slice(2);
if (!destination) throw Error('usage: node look/interactions.mjs NEW_OUT --world SNAPSHOT [--at X,Y] [--mpp 0.2] [--px 340] [--duration 12] [--dt 0.5] [--search 4]');
const options = {};
for (let i = 0; i < args.length; i++) {
  const flag = args[i];
  if (!['--world', '--at', '--mpp', '--px', '--duration', '--dt', '--search', '--months', '--real'].includes(flag) || !args[i + 1]) throw Error(`unknown or incomplete option ${flag}`);
  options[flag.slice(2)] = args[++i];
}
if (!options.world) throw Error('--world is required');
const out = resolve(destination), world = resolve(options.world);
if (existsSync(out)) throw Error(`output already exists: ${out}`);
const px = Number(options.px ?? 340), mpp = Number(options.mpp ?? 0.2), duration = Number(options.duration ?? 12), dt = Number(options.dt ?? 0.5);
const search = Number(options.search ?? 4), months = Number(options.months ?? 1);
const at = options.at?.split(',').map(Number) ?? null, real = options.real === undefined ? null : Number(options.real);
if (!Number.isInteger(px) || px < 64 || px > 2048 || !(mpp > 0) || !(dt > 0 && dt <= 1) || !(duration >= dt && duration <= 120) || !Number.isInteger(search) || search < 1 || search > 16 || !Number.isInteger(months) || months < 0 || (real !== null && (!Number.isFinite(real) || real < 0)) || (at && (at.length !== 2 || at.some(v => !Number.isFinite(v))))) throw Error('invalid camera, duration, step, search or month count');
const KINDS = ['none', 'drink', 'crossing', 'wading', 'low-cover', 'dust', 'leaves', 'snow', 'dry-ground'];
const report = { world, camera: { at, mpp, px }, timing: { months, duration, dt, requestedReal: real }, candidates: [], observations: [], captures: [], lifecycle: {}, errors: [], complete: false,
  limitations: ['Animal locations come from the visible sprite table and its current motion key, not a census of the world.', 'The world is held while presentation time advances. A bounded future-key search may select a later real-time interval, recorded as futureOffset; at each step the tool explicitly requests a frame.', 'Navigation observations are approximately 8 m and water footprints can differ from the rendered surface; an emitted event is not by itself proof of visible water contact.', 'The hidden-page check changes document.hidden in this diagnostic copy; it does not reproduce a browser freezing a background tab.', 'A zero-event sequence cannot establish that event cleanup works.', 'Each screenshot requires zero uncovered pixels and records the page’s settling state.'] };
const save = () => writeFileSync(join(out, 'interactions.json'), JSON.stringify(report, null, 2) + '\n');
mkdirSync(out, { recursive: true });
mkdirSync(join(P.OUT, 'given'), { recursive: true });
const saved = `given/interactions-${process.pid}-${basename(world)}`;
copyFileSync(world, join(P.OUT, saved));
save();
let server, browser;
try {
  P.site(`site-interactions-${process.pid}`, null, `const interactionUnits = map.st.budget.units.bind(map.st.budget);
map.st.budget.units = (work, pace) => work === 'plate' ? 2 * PLATE_SIDE * PLATE_SIDE : interactionUnits(work, pace);
scaleBar = () => {};`);
  ({ server } = await P.serve());
  const url = `http://127.0.0.1:${server.address().port}`;
  browser = await P.launch();
  const page = await P.open(browser, url, `site-interactions-${process.pid}`, saved, { px, init: CLOCK, months });
  await page.evaluate(() => { window.__ew.herdSet.badges = false; window.__ew.setGear(0); window.__ew.map.invalidate(); });
  report.identity = await page.evaluate(() => { const m = window.__ew.world.meta; return { seed: m.seed, w: m.w, h: m.h, cellM: m.cell_m, year: m.frames[0].year }; });
  // The held world can be open before its first taker table is adopted by the walk.
  try { await page.waitForFunction(() => { const e = window.__ew; return !!e.live?.takers && e.walkSource.world === e.world && e.walkSource.taken !== null; }, null, { timeout: 900000, polling: 250 }); } catch { /* record the missing table below */ }
  report.source = await page.evaluate(() => { const e = window.__ew, s = e.walkSource; return { world: !!s.world, taken: !!s.taken, slots: s.slots?.slots?.length ?? 0, cells: s.after?.cells?.length ?? 0, reads: e.reads() }; });
  console.log(`walk source: ${JSON.stringify({world:report.source.world, taken:report.source.taken, slots:report.source.slots, cells:report.source.cells})}`); save();
  const startClock = () => page.evaluate(() => performance.now() / 1000);
  const draw = () => page.evaluate(async () => { window.__ew.map.invalidate(); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); });
  // Only entries actually resident in the sprite table qualify. Read keys without calling
  // the event producer, so looking for a candidate cannot generate an effect.
  async function visible(offset = 0) {
    return page.evaluate(offset => {
      const e = window.__ew, sprite = e.sprites, source = e.walkSource, t = e.between.now().ms / 1000 + offset, out = [];
      if (!sprite || !source.last) return { now: t, resident: 0, rows: [], listedGroups: source.listed?.length ?? 0, reads: e.reads() };
      const box = source.last.box, max = Math.min(sprite.used.length, 65536);
      for (let i = 0; i < max && out.length < 128; i++) {
        if (!sprite.used[i] || sprite.sources[sprite.srcOf[i]] !== source) continue;
        const id = sprite.idOf[i], group = source.byId.get(Math.floor(id / 4096));
        if (!group) continue;
        const rank = group.ranks[0] + id % 4096;
        if (!group.visible(rank, t)) continue;
        const k = group.keyOf(rank, t);
        const age = Math.min(Math.max(t, k.t0), k.t1) - k.t0, x = k.p0[0] + k.v[0] * age, y = k.p0[1] + k.v[1] * age;
        if (k.alpha <= 0 || x < box[0] || x > box[2] || y < box[1] || y > box[3]) continue;
        const speed = Math.hypot(...k.v), plan = group.planAt(t), drink = plan.activity === 2 && !!plan.main.drink && k.pose === 1 && speed === 0 && t >= k.t0 && t < Math.min(k.t1, plan.start + plan.main.trackLocal - plan.main.drink.regroupS);
        out.push({ id, rank, x, y, length: k.lengthM, speed, pose: k.pose, alpha: k.alpha, t0: k.t0, t1: k.t1, drink, group: group.id });
      }
      out.sort((a, b) => Number(b.drink) - Number(a.drink) || Number(b.speed > 0) - Number(a.speed > 0) || b.length - a.length);
      return { now: t, offset, resident: sprite.live, listedGroups: source.listed?.length ?? 0, reads: e.reads(), rows: out };
    }, offset);
  }
  const wakes = () => page.evaluate(() => { const e = window.__ew, t = e.between.now().ms / 1000; return { now: t, ...e.walkSource.wakes.debug(t), readsThisFrame: e.walkSource.wakes.reads, trackedBodies: e.walkSource.wakes.seen.size, view: e.walkSource.last?.box ?? null, spriteRows: e.sprites.live, hold: e.holds.why(), year: e.world.meta.frames[0].year }; });
  const capture = async (name, extra = {}) => {
    await draw();
    const w = await wakes();
    const reads = await page.evaluate(() => window.__ew.reads());
    if (reads.uncoveredPx > 0) throw Error(`cannot capture ${name}: ${reads.uncoveredPx} pixels remain uncovered`);
    const file = join(out, `${name}.png`);
    await P.shot(page, file, { drawn: true, away: true });
    report.captures.push({ name, file, now: w.now, active: w.active, reads, ...extra }); save();
  };
  let centres = at ? [at] : await page.evaluate(limit => {
    const e = window.__ew, now = e.between.now().ms / 1000, frame = e.walkSource.walk(now)?.cells;
    if (!frame) return [];
    const cells = new Map();
    for (const s of frame.readings.now.takers.cells.flatMap(c => frame.cell(c.cell).slots)) if (s.is > 0 && s.adultM >= 0.5 && s.walkMs > 0) {
      const id = `${s.sx},${s.sy}`, v = cells.get(id) ?? { at: [s.sx + 0.5, s.sy + 0.5], count: 0 };
      v.count += s.is * s.adultM; cells.set(id, v);
    }
    return [...cells.values()].sort((a,b) => b.count - a.count).slice(0, limit).map(v => v.at);
  }, search);
  if (!centres.length) throw Error('no mobile animal slots were available in this world');
  let chosen = null, chosenAt = null;
  // A square centre need not contain any members. Ask the walk for groups on its
  // actual kept ground, then aim the warm view at one of their current positions.
  async function groupPoint(centre, real) {
    for (let attempt = 0; attempt < 30; attempt++) {
      const found = await page.evaluate(({ centre, real }) => {
        const e = window.__ew, table = e.walkSource.walk(real), sx = Math.floor(centre[0]), sy = Math.floor(centre[1]);
        if (!table) return null;
        const c = table.cellM, groups = table.look([sx * c, sy * c, (sx + 1) * c, (sy + 1) * c], 0.5, 4096, 1).filter(g => g.spec.adultM >= 0.5).slice(0, 12);
        for (const g of groups) {
          if (!g.settle(real)) continue;
          let rank = g.ranks[0];
          while (rank < Math.min(g.ranks[1], g.ranks[0] + 8) && !g.visible(rank, real)) rank++;
          if (rank >= Math.min(g.ranks[1], g.ranks[0] + 8)) continue;
          const k = g.keyOf(rank, real), age = Math.min(Math.max(real, k.t0), k.t1) - k.t0;
          if (k.alpha <= 0) continue;
          return [(k.p0[0] + k.v[0] * age) / e.world.meta.cell_m, (k.p0[1] + k.v[1] * age) / e.world.meta.cell_m];
        }
        return null;
      }, { centre, real });
      if (found) return found;
      await new Promise(r => setTimeout(r, 500));
    }
    return null;
  }
  for (const centre0 of centres) {
    const now = real ?? await startClock();
    const centre = at ? centre0 : (await groupPoint(centre0, now)) ?? centre0;
    // Keep the warm scale close enough to show real small bodies. The presentation
    // clock advances through the body's fade while the simulator stays held.
    const warmMpp = mpp;
    await P.look(page, { x: centre[0], y: centre[1], mpp: warmMpp, real: now });
    await P.shot(page);
    await P.look(page, { x: centre[0], y: centre[1], mpp: warmMpp, real: now + 5 });
    await P.shot(page);
    await draw();
    if (!at) {
      // The camera's first draw may have completed the navigation tile requested above.
      const grounded = await groupPoint(centre0, now + 5);
      if (grounded && Math.hypot(grounded[0] - centre[0], grounded[1] - centre[1]) > 1e-5) {
        await P.look(page, { x: grounded[0], y: grounded[1], mpp: warmMpp, real: now + 5 });
        await P.shot(page);
        await draw();
      }
    }
    // Future keys are the walk's own plans, not injected activity. The view remains fixed
    // during this bounded search, and the chosen time is recorded in the report.
    const pending = [0, 15, 60, 180, 600, 1800, 3600], tried = new Set();
    for (let probes = 0; pending.length && probes < 32; probes++) {
      pending.sort((a, b) => a - b);
      const offset = pending.shift();
      const rounded = Math.round(offset * 1000);
      if (tried.has(rounded)) continue;
      tried.add(rounded);
      const found = await visible(offset);
      report.candidates.push({ centre, warmMpp, ...found }); save();
      console.log(`candidate ${centre.join(',')} +${offset.toFixed(2)}s: ${found.rows.length} visible bodies (${found.resident} resident rows)`);
      const candidate = found.rows.find(v => v.drink || v.speed > 0);
      if (candidate) {
        chosen = { ...candidate, observedTime: found.now, futureOffset: offset };
        chosenAt = at ?? [candidate.x / report.identity.cellM, candidate.y / report.identity.cellM];
        break;
      }
      // Probe just after actual key boundaries as well as coarse offsets, so brief
      // steps between long rests are not skipped by an arbitrary sampling grid.
      for (const row of found.rows) {
        const next = row.t1 - (found.now - offset) + 0.05;
        if (Number.isFinite(next) && next > offset + 1e-4 && next <= 3600) pending.push(next);
      }
      if (!found.rows.length) break;
    }
    if (chosen) break;
  }
  if (!chosen) throw Error('no resident moving or drinking body was found in the bounded search; use --at for a known animal site');
  report.chosen = chosen;
  report.camera.at = chosenAt;
  const base = chosen.observedTime;
  await P.look(page, { x: chosenAt[0], y: chosenAt[1], mpp, real: base });
  await P.shot(page);
  await draw();
  // Freezing both clocks prevents processing time in software rendering from moving the walk.
  const begin = base;
  await page.evaluate(ms => { window.__clock.hold(ms); window.__ew.between.hold(1, ms); window.__ew.map.invalidate(); }, begin * 1000);
  await draw();
  const initial = await wakes();
  await capture('start', { selectedId: chosen.id });
  const seenIds = new Set(initial.events.map(e => e.id));
  let eventShots = 0;
  for (let t = dt; t <= duration + 1e-9; t += dt) {
    await page.evaluate(ms => { window.__clock.hold(ms); window.__ew.between.hold(1, ms); window.__ew.map.invalidate(); }, (begin + t) * 1000);
    await draw();
    const state = await wakes();
    const fresh = state.events.filter(e => !seenIds.has(e.id));
    state.events.forEach(e => seenIds.add(e.id));
    report.observations.push({ elapsed: +t.toFixed(4), ...state, newKinds: fresh.map(e => KINDS[e.kind] ?? `unknown-${e.kind}`) });
    if (fresh.length) console.log(`t=${t.toFixed(2)} s: ${fresh.length} new ${fresh.map(e => KINDS[e.kind] ?? e.kind).join(', ')}`);
    if (fresh.length && eventShots < 4) { await capture(`event-${++eventShots}`, { elapsed: t, events: fresh }); }
    save();
    if (page.errors.length) throw Error(page.errors.join('; '));
  }
  const before = await wakes();
  const m = report.identity, viewSquares = px * mpp / m.cellM;
  const distant = [chosenAt[0] < m.w / 2 ? Math.min(m.w - 0.1, chosenAt[0] + Math.max(2, 3 * viewSquares)) : Math.max(0.1, chosenAt[0] - Math.max(2, 3 * viewSquares)), chosenAt[1]];
  let clock = begin + duration;
  // Each lifecycle probe requires an event active immediately beforehand; no event means inconclusive.
  async function prime() {
    await P.look(page, { x: chosenAt[0], y: chosenAt[1], mpp, real: clock });
    await draw();
    let state = await wakes();
    for (let n = 0; n < Math.ceil(6 / dt) && !state.active; n++) {
      clock += dt;
      await page.evaluate(ms => { window.__clock.hold(ms); window.__ew.between.hold(1, ms); window.__ew.map.invalidate(); }, clock * 1000);
      await draw(); state = await wakes();
    }
    return state;
  }
  const panBefore = await prime();
  await P.look(page, { x: distant[0], y: distant[1], mpp, real: clock });
  await draw();
  const pan = await wakes();
  const outside = pan.view ? pan.events.filter(e => e.x < pan.view[0] || e.x > pan.view[2] || e.y < pan.view[1] || e.y > pan.view[3]) : pan.events;
  report.lifecycle.pan = { from: chosenAt, to: distant, activeBefore: panBefore.active, activeAfter: pan.active, outsideView: outside.length, status: panBefore.active ? (outside.length ? 'failed' : 'observed') : 'inconclusive-no-active-events' };
  const zoomBefore = await prime();
  await P.look(page, { x: chosenAt[0], y: chosenAt[1], mpp: Math.max(100, mpp * 1000), real: clock });
  await draw();
  const zoom = await wakes();
  report.lifecycle.zoom = { activeBefore: zoomBefore.active, activeAfter: zoom.active, status: zoomBefore.active ? (zoom.active ? 'failed-or-not-yet-cleared' : 'observed') : 'inconclusive-no-active-events' };
  const hiddenBefore = await prime();
  // Exercise the same visibility predicate without changing the actual tab's lifecycle.
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange')); window.__ew.map.invalidate(); });
  await draw();
  const hidden = await wakes();
  report.lifecycle.hidden = { activeBefore: hiddenBefore.active, activeAfter: hidden.active, status: hiddenBefore.active ? (hidden.active ? 'failed-or-no-hidden-frame' : 'observed') : 'inconclusive-no-active-events' };
  await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
  report.emitted = KINDS.map((kind, i) => ({ kind, count: Math.max(0, (before.emitted[i] ?? 0) - (initial.emitted[i] ?? 0)) }));
  console.log(`lifecycle: ${JSON.stringify(report.lifecycle)}`);
  report.complete = true;
} catch (error) { report.errors.push(String(error)); throw error; }
finally { save(); if (browser) await browser.close(); if (server) server.close(); }
