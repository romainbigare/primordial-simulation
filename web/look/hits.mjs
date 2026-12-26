// `hits OUT [--world FILE] [--at X,Y] [--speed MS_PER_MP] [--screen-ms MS] [--only stomp,flick,season,coming,shower,forest] [--true yes]`: the god tools' blows
// played on a pretend phone and counted (README.md "The blows"). The real built page, its core and its tools run in the headless
// browser with the heavy programs made stubs (ground.mjs `stubbed`), so the map's logic (versions, queue, budget, plates) runs whole and
// the pixels cost nothing; the card's time is played by holding each batch's fence until a phone would have finished it.
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join, basename, resolve } from 'node:path';
import * as P from './page.mjs';
import { stubbed, KEEP, LLVM_PASSES } from './ground.mjs';
import { lab, sheet } from './lab.mjs';
import { worlds, dates } from './worlds.mjs';
import { findForest } from './forest.mjs';

/** The programs made whole with `--trees yes`: the question the flick asks of the card for the trees it takes, and the marks' decisions it reads (their machine
 * code takes some 20 s here; without them a flick finds no tree, and nothing else of the map's logic changes). */
const TREE_PROGRAMS = ['marks', 'reach', 'trees_query'];
/** The programs made whole with `--true yes`: the ground's, so the pictures show the marks on it, and the flick's. */
const TRUE_PROGRAMS = [...KEEP, ...TREE_PROGRAMS, 'cover', 'touch_layers'];
/** With `--true yes`, the map is pictured when the pretend card has done this much work since a blow's contact, ms. */
const PICTURE_AT_MS = [100, 500, 2000];
/** The owner's phone: its screen (css px), its pixels a css pixel, the ms a megapixel of plates takes close up and the fixed ms of a batch's screen. */
const SCREEN = [390, 675], DPR = 2, MS_PER_MP = 650, SCREEN_MS = 15;
/** The owner's view (squares, and metres a css pixel of the blows' and the shower's views) and the shower's brush, m. */
const AT = [21.37, 14.83], CLOSE_MPP = 0.2, OWNER_MPP = 0.335, FAR_MPP = 16, SHOWER_RADIUS_M = 2000, SHOWER_HELD_MS = 6000;
/** Blows come this far apart, ms; a flick is a swipe of this many css px, one wave this many css px to each side, in this many moves this far apart, ms. */
const BLOW_EVERY_MS = 3000, SWIPE_PX = 240, SWIPE_WAVE_PX = 60, SWIPE_MOVES = 60, SWIPE_MOVE_MS = 10;
/** The longest wait for all to be quiet after a scenario's last blow, ms (past it the scenario is told not quiet). */
const QUIET_MOST_MS = 45000;
/** The shower's: its fires and the months after may keep the map at work for long, so what it did is counted over a fixed tail, ms. */
const SHOWER_TAIL_MS = 15000;
/** The longest wait for the page's first whole picture, or for a mark to show with the ground's program whole, ms. */
const FIRST_MOST_MS = 900000;
/** A batch that this machine landed this much later than the pretend card asked is told as late, ms. */
const REAL_LATE_MS = 30;

const secs = ms => `${(ms / 1000).toFixed(1)} s`;

/** In the page: the pretend card. Each batch's fence lands no sooner than a phone would have finished it: its plate pixels (decided cells counted as
 * the pixels they draw, map-jobs.ts) at `perMp` ms a megapixel and `screenMs` more, the batches one after another. */
function card({ perMp, screenMs, lateMs }) {
  const e = window.__ew, gpu = e.map.st.gpu, send = gpu.submit.bind(gpu), C = window.__card = { batches: 0, pretend_ms: 0, late: 0, done_ms: 0, stop_ms: Infinity, stopped: false };
  let free = 0, counted = e.platesDrawn().px;
  gpu.submit = () => {
    const fence = send(), sent = performance.now(), px = e.platesDrawn().px - counted;
    counted += px;
    const ready = free = Math.max(sent, free) + screenMs + (px / 1e6) * perMp;
    let landedAt = 0;
    const cost = screenMs + (px / 1e6) * perMp;
    C.batches++; C.pretend_ms += cost;
    // (A batch that would take the card's work past `stop_ms` is held, so that the screen stands for a picture.)
    const landed = () => {
      if (landedAt || performance.now() < ready || !fence.landed()) return landedAt > 0;
      if (C.done_ms + cost > C.stop_ms) { C.stopped = true; return false; }
      C.done_ms += cost;
      landedAt = performance.now();
      if (landedAt - ready > lateMs) C.late++;
      return true;
    };
    return {
      landed, ms: () => (landedAt || performance.now()) - sent,
      done: () => Promise.all([fence.done(), new Promise(ok => setTimeout(ok, Math.max(ready - performance.now(), 0)))]).then(() => {}),
    };
  };
}

/** In the page: the book the scenarios are read from (`window.__hits`): each version begun with what became of it, each mark's first showing, the frames' gaps and what each batch drew into plates. */
function watch() {
  const PLATE_MP = 256 * 256 / 1e6, e = window.__ew, v = e.map.st.versions, H = window.__hits = { versions: [], seen: new Map(), gaps: [], screens: [], moved: [], draws: [] };
  // (Each batch as it is sent, with the pixels of the plates it draws: map-jobs.ts `Drew`.)
  const st = e.map.st;
  let sent = st.sent;
  Object.defineProperty(st, 'sent', { get: () => sent, set: batch => { sent = batch; if (batch?.draws.length) H.draws.push({ at: performance.now(), draws: batch.draws }); } });
  // (Each time the hand's stroke is said to have moved the ground: a meteor's crater as it lands.)
  const swept = e.map.swept.bind(e.map);
  e.map.swept = (under, hand) => { if (hand) H.moved.push(performance.now()); return swept(under, hand); };
  const begin = v.begin.bind(v), commit = v.commit.bind(v), drop = v.drop.bind(v);
  const open = () => H.versions.find(x => x.id === v.pending?.id);
  v.begin = (...args) => {
    const was = open();
    if (was && !was.committed) was.end = 'replaced';
    const made = begin(...args);
    const squares = made.boxes?.map(b => b.map(v => Math.round(v * 100) / 100));
    H.versions.push({ id: made.id, squares, mp: e.platesDrawn().plateMp, box: made.boxes !== null, of: made.of, at: performance.now(), committed: 0, end: '' });
    return made;
  };
  v.commit = now => { const at = open(), done = commit(now); if (at) { at.committed = performance.now(); at.plates = Math.round((e.platesDrawn().plateMp - at.mp) / PLATE_MP); } return done; };
  v.drop = () => { const at = open(); if (at) at.end = 'let go'; drop(); };
  let composed = -1, last = performance.now();
  const tick = () => {
    const now = performance.now();
    H.gaps.push({ at: now, ms: now - last });
    last = now;
    if (e.composed() !== composed) {
      H.screens.push({ at: now, pending: v.pending !== null, mp: e.platesDrawn().plateMp });
      composed = e.composed();
      e.struck().forEach((m, i) => { if (!H.seen.has(i) && e.markSeen(m)) H.seen.set(i, { at: now, drawn: e.platesDrawn() }); });
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** In the page: whether nothing moves: the map settled, no event of the tools going on and no version on the way. */
function quietNow() {
  const e = window.__ew;
  return e.map.settled() && !e.events.busy() && !e.events.blow.inAir() && !e.map.st.versions.pending;
}

/** Wait till all is quiet (`quietNow` at 4 looks in a row), at most `most` ms; whether it was. */
async function quiet(page, most = QUIET_MOST_MS) {
  const from = Date.now();
  for (let calm = 0; calm < 4;) {
    calm = (await page.evaluate(quietNow)) ? calm + 1 : 0;
    if (Date.now() - from > most) return false;
    await page.waitForTimeout(150);
  }
  return true;
}

/** Put the camera with square (x, y) in the middle of the map, a css pixel `mpp` m (the clock runs on). */
const view = (page, at, mpp) => page.evaluate(([x, y, mpp]) => {
  const e = window.__ew, m = e.map, cv = document.getElementById('cv'), s = e.world.meta.cell_m / mpp;
  m.st.cam = { s, ox: cv.clientWidth / 2 - x * s, oy: cv.clientHeight / 2 - y * s }; m.st.fitted = false; m.invalidate();
}, [...at, mpp]);

/** A tap of the Stomp tool: pressed and lifted at the phone's sight. */
const stomp = (page, at) => page.evaluate(async ([x, y]) => {
  const e = window.__ew;
  e.god.pick(e.godTool('Stomp')); e.god.start(x, y);
  await new Promise(ok => setTimeout(ok, 50));
  e.god.end();
}, at);

/** A swipe of the Flick tool from the square `at` to the east in one wave, as a finger moves: a point at each `every` ms of the page's clock, those due at once where the page's thread was held. */
const flick = (page, at) => page.evaluate(async ([x, y, px, wave, moves, every]) => {
  const e = window.__ew, sq = 1 / e.map.st.cam.s, from = performance.now();
  e.god.pick(e.godTool('Flick')); e.god.start(x, y, false, from);
  for (let i = 1; i <= moves; i++) {
    if (performance.now() < from + i * every) await new Promise(ok => setTimeout(ok, every));
    e.god.move(x + (i / moves) * px * sq, y + Math.sin(2 * Math.PI * i / moves) * wave * sq, from + i * every);
  }
  e.god.end();
}, [...at, SWIPE_PX, SWIPE_WAVE_PX, SWIPE_MOVES, SWIPE_MOVE_MS]);

/** The shower held for `SHOWER_HELD_MS` over the square `at`. */
const shower = (page, at) => page.evaluate(async ([x, y, radius, held]) => {
  const e = window.__ew;
  e.god.pick(e.godTool('Meteor shower')); e.god.radius = radius; e.god.start(x, y);
  await new Promise(ok => setTimeout(ok, held));
  e.god.end();
}, [...at, SHOWER_RADIUS_M, SHOWER_HELD_MS]);

/** The scenarios, by name: the view's metres a css pixel, the blows (null where the scenario is one hold) and what is done before the first. */
const SCENARIOS = {
  stomp: { mpp: CLOSE_MPP, blows: 3, blow: stomp },
  flick: { mpp: CLOSE_MPP, blows: 5, blow: flick },
  season: { mpp: CLOSE_MPP, blows: 3, blow: stomp, before: seasonDueNow },
  coming: { mpp: CLOSE_MPP, blows: 1, blow: async () => {}, before: seasonDueNow },
  shower: { mpp: FAR_MPP, blows: 1, blow: shower, tailMs: SHOWER_TAIL_MS },
  forest: { mpp: OWNER_MPP, blows: 5, blow: flick, find: findForest, asked: true },
};

/** Step the world to its next season and wait until that season's version of the map is being drawn. */
async function seasonDueNow(page) {
  await page.evaluate(() => window.__ew.live.step(window.__ew.seasonMonths()));
  await page.waitForFunction(() => window.__ew.map.st.versions.pending?.of === 'season', null, { timeout: 60000, polling: 50 });
}

/** Play scenario `s` and read what it did: at `at`, or where it finds its own place (`s.find`). */
async function play(page, name, s, at) {
  if (s.find) { const { x, y } = await page.evaluate(s.find); at = [x, y]; }
  await view(page, at, s.mpp);
  const settled = await quiet(page);
  if (s.before) await s.before(page);
  const from = await page.evaluate(() => ({ at: performance.now(), struck: window.__ew.struck().length, drawn: window.__ew.platesDrawn() }));
  for (let i = 0; i < s.blows; i++) {
    const t = Date.now();
    await s.blow(page, at);
    if (i < s.blows - 1) await page.waitForTimeout(Math.max(BLOW_EVERY_MS - (Date.now() - t), 0));
  }
  const calm = await quiet(page, s.tailMs);
  const waits = calm ? [] : await page.evaluate(() => window.__ew.map.unsettled());
  const read = await page.evaluate(from => {
    const e = window.__ew, H = window.__hits;
    return {
      now: performance.now(), drawn: e.platesDrawn(),
      marks: e.struck().slice(from.struck).map((m, k) => ({ ...m, seen: H.seen.get(from.struck + k) ?? null })),
      versions: H.versions.filter(v => v.committed > from.at || v.at >= from.at || (!v.committed && !v.end)),
      slow: e.slowFrames().filter(f => f.at >= from.at), draws: H.draws.filter(d => d.at >= from.at), gaps: H.gaps.filter(g => g.at >= from.at), screens: H.screens.filter(s => s.at >= from.at), moved: H.moved.filter(t => t >= from.at),
    };
  }, from);
  return { name, settled, calm, waits, from, ...read };
}

/** `--true yes`: one stomp and one flick on a world held, with the ground's programs whole, the map pictured after each at `PICTURE_AT_MS` of the card's work:
 * `OUT/true_<blow>_<ms>.png`, one more once the mark counts as seen, one settled and one with the whole map drawn anew (they must be alike: a version of
 * places leaves no plate old), and `OUT/true.png` (a row a blow). */
async function pictures(page, labPage, out, at) {
  const items = [];
  // (The world holds: a picture takes minutes here, and a month passes in 20 s.)
  await page.evaluate(() => window.__ew.hold(true));
  await quiet(page, FIRST_MOST_MS);
  for (const [name, blow] of [['stomp', stomp], ['flick', flick]]) {
    await view(page, at, CLOSE_MPP);
    await quiet(page);
    const base = await page.evaluate(([first]) => { const C = window.__card; C.stopped = false; C.stop_ms = C.done_ms + first; return C.done_ms; }, PICTURE_AT_MS);
    await blow(page, at);
    for (const ms of PICTURE_AT_MS) {
      await page.evaluate(stop => { const C = window.__card; C.stopped = false; C.stop_ms = stop; }, base + ms);
      // (The card stands at the mark, or the map is quiet with less work than that.)
      for (let calm = 0, from = Date.now(); calm < 4 && Date.now() - from < QUIET_MOST_MS; await page.waitForTimeout(150))
        calm = (await page.evaluate(quietNow)) ? calm + 1 : (await page.evaluate(() => window.__card.stopped)) ? 4 : 0;
      const { png } = await P.shot(page, join(out, `true_${name}_${ms}.png`), { drawn: true });
      items.push({ label: `${name}, ${ms} ms of the card after contact`, png });
    }
    await page.evaluate(() => { window.__card.stop_ms = Infinity; });
    // (Once the screen holds the mark by `markSeen`: the picture checks that rule against the pixels. This machine draws the ground slowly.)
    await page.waitForFunction(() => window.__hits.seen.size === window.__ew.struck().length, null, { timeout: FIRST_MOST_MS, polling: 200 });
    items.push({ label: `${name}, mark seen`, png: (await P.shot(page, join(out, `true_${name}_seen.png`), { drawn: true })).png });
    await quiet(page, FIRST_MOST_MS);
    items.push({ label: `${name}, settled`, png: (await P.shot(page, join(out, `true_${name}_settled.png`), { drawn: true })).png });
    // (Another look key: a version of the whole map, drawn from nothing kept.)
    await page.evaluate(() => { const m = window.__ew.map; m.st.versions.shown.look = ''; m.invalidate(); });
    await page.waitForFunction(() => window.__ew.map.st.versions.pending !== null, null, { timeout: QUIET_MOST_MS, polling: 20 });
    await quiet(page, FIRST_MOST_MS);
    items.push({ label: `${name}, whole map drawn anew`, png: (await P.shot(page, join(out, `true_${name}_anew.png`), { drawn: true })).png });
  }
  writeFileSync(join(out, 'true.png'), await sheet(labPage, items, PICTURE_AT_MS.length + 3));
}

/** The longest of the frames of the page's thread between `a` and `b` (ms of the page's clock): its ms and its largest parts, and the longest gap between two animation frames. */
function frames(run, a, b) {
  const slow = run.slow.filter(f => f.at >= a && f.at < b).sort((x, y) => y.ms - x.ms)[0];
  const gap = Math.max(0, ...run.gaps.filter(g => g.at >= a && g.at < b).map(g => g.ms));
  return { gap_ms: Math.round(gap), slow_ms: slow ? slow.ms : null, parts: slow ? Object.entries(slow.parts).slice(0, 4).map(([k, v]) => `${k} ${v}`) : [] };
}

/** The plates a blow's batches made and their megapixels, by cause: the version of the mark (`mark`: the first begun from its naming), the versions drawn aside after it (`later`), and plates drawn again in place of the one kept (`place`). */
function causes(batches, mark) {
  const by = { mark: { plates: 0, mp: 0 }, later: { plates: 0, mp: 0 }, place: { plates: 0, mp: 0 } };
  for (const { draws } of batches) for (const d of draws) {
    const of = by[!d.aside ? 'place' : d.version === mark ? 'mark' : 'later'];
    of.mp += d.px / 1e6; of.plates += d.whole ? 1 : 0;
  }
  for (const of of Object.values(by)) of.mp = +of.mp.toFixed(2);
  return by;
}

/** The causes (`causes`) as a line. */
const causesLine = by => `mark's version ${by.mark.plates} plates (${by.mark.mp} MP), versions after ${by.later.plates} (${by.later.mp}), in place ${by.place.plates} (${by.place.mp})`;

/** A version as told: whole or box, when it began after `t`, and what became of it. */
const versionOf = (t, v) => ({ kind: `${v.box ? 'box' : 'whole'} ${v.of}`, began_ms: Math.round(v.at - t), commit_ms: v.committed ? Math.round(v.committed - v.at) : null, end: v.committed ? 'shown' : v.end || 'on the way' });

/** While a version is on the way: the screens the card showed a second (their median gap) and the gap the 95th part of them keep under, ms, and the megapixels of plates a second. */
function whilePending(screens) {
  const gaps = [];
  let mp = 0, ms = 0;
  for (let i = 1; i < screens.length; i++) {
    const a = screens[i - 1], b = screens[i];
    if (!a.pending || !b.pending) continue;
    gaps.push(b.at - a.at); ms += b.at - a.at; mp += b.mp - a.mp;
  }
  if (!gaps.length) return null;
  gaps.sort((a, b) => a - b);
  const at = share => gaps[Math.min(Math.floor(share * gaps.length), gaps.length - 1)];
  return { screens: gaps.length, median_fps: +(1000 / at(0.5)).toFixed(1), gap_95_ms: Math.round(at(0.95)), mp_a_second: +(mp / ms * 1000).toFixed(2) };
}

/** How long from each move of the ground by the hand till its crater is seen: the first version begun after it that the hand or a whole map takes is shown (ms: how many, the median, the worst, and those not seen). */
function craters(run) {
  const waits = run.moved.map(t => {
    const v = run.versions.find(v => v.at >= t && (v.of === 'hand' || !v.box));
    return v?.committed ? v.committed - t : Infinity;
  }).sort((a, b) => a - b);
  if (!waits.length) return null;
  const seen = waits.filter(w => w < Infinity);
  return { landings: waits.length, median_ms: Math.round(waits[Math.floor(waits.length / 2)]), worst_ms: Math.round(seen.at(-1) ?? 0), unseen: waits.length - seen.length };
}

/** The numbers of a scenario: a row for each blow (from its contact to the next one's) and the scenario's sums. */
function tally(run) {
  const start = run.from.at, marks = run.marks.length ? run.marks : [{ atMs: start, drawn: run.from.drawn, seen: null, tool: run.name, namedMs: start }];
  const blows = marks.map((m, i) => {
    // (A blow's version begins when the hand lets go, before its contact: the versions of a blow are those from its naming.)
    const next = marks[i + 1]?.namedMs ?? run.now, mine = run.versions.filter(v => v.at >= (i ? m.namedMs : start) && v.at < next);
    const mp = m.seen ? m.seen.drawn.plateMp - m.drawn.plateMp : null;
    return {
      tool: m.tool, by: causes(run.draws.filter(d => d.at >= (i ? m.namedMs : start) && d.at < next), mine[0]?.id), contact_ms: Math.round(m.atMs - start), seen_ms: m.seen ? Math.round(m.seen.at - m.atMs) : null,
      mp_to_seen: mp === null ? null : +mp.toFixed(2), plates_to_seen: mp === null ? null : Math.round(m.seen.drawn.plates - m.drawn.plates),
      versions: mine.map(v => versionOf(m.atMs, v)), ...frames(run, m.atMs, next),
    };
  });
  const mp = run.drawn.plateMp - run.from.drawn.plateMp, first = marks[0].atMs;
  return {
    shown_versions: run.name === 'shower' ? run.versions.filter(v => v.plates !== undefined).map(v => ({ of: v.of, plates: v.plates, squares: v.squares })) : undefined, scenario: run.name, quiet_before: run.settled, quiet_after: run.calm, waits_for: run.waits, quiet_after_last_contact_ms: Math.round(run.now - marks.at(-1).atMs),
    mp_first_contact_to_quiet: +(run.drawn.plateMp - marks[0].drawn.plateMp).toFixed(2), mp_all: +mp.toFixed(2), plates_all: Math.round(run.drawn.plates - run.from.drawn.plates),
    by: blows.reduce((all, b) => { for (const k of Object.keys(all)) { all[k].plates += b.by[k].plates; all[k].mp = +(all[k].mp + b.by[k].mp).toFixed(2); } return all; }, causes([], 0)),
    versions_on_the_way_at_first_contact: run.versions.filter(v => v.at < first && (!v.committed || v.committed > first)).map(v => versionOf(first, v)),
    versions_all: run.versions.map(v => versionOf(first, v)), pending: whilePending(run.screens), craters: craters(run), ...frames(run, start, run.now), blows,
  };
}

/** The table of `rows` printed. */
function print(rows, say) {
  const s = v => (v === null ? '-' : (v / 1000).toFixed(2));
  const vers = list => list.map(v => `${v.kind} ${v.commit_ms === null ? v.end : (v.commit_ms / 1000).toFixed(1) + 's'}`).join(', ') || '-';
  for (const r of rows) {
    say(`\n${r.scenario}: ${r.plates_all} plates (${r.mp_all} MP) in all, quiet ${s(r.quiet_after_last_contact_ms)} s after the last contact${r.quiet_after ? '' : ` (NOT quiet: ${r.waits_for.join()})`}${r.quiet_before ? '' : ' (NOT quiet at the start)'}; longest gap ${r.gap_ms} ms`);
    say(`  drawn to quiet: ${causesLine(r.by)}`);
    if (r.versions_on_the_way_at_first_contact.length) say(`  on the way at the first contact: ${vers(r.versions_on_the_way_at_first_contact)}`);
    if (r.scenario === 'shower') { say(`  versions begun (${r.versions_all.length}): ${vers(r.versions_all)}`); }
    else for (const [i, b] of r.blows.entries()) say(`  ${b.tool} ${i + 1}: seen ${s(b.seen_ms)} s, ${b.plates_to_seen ?? '-'} plates (${b.mp_to_seen ?? '-'} MP); versions: ${vers(b.versions)}; longest gap ${b.gap_ms} ms\n    ${causesLine(b.by)}`);
    for (const of of ['hand', 'event']) {
      const shown = (r.shown_versions ?? []).filter(v => v.of === of);
      if (shown.length) say(`  ${of}: ${shown.length} versions shown, ${(shown.reduce((a, v) => a + v.plates, 0) / shown.length).toFixed(1)} plates a version; boxes in squares ${shown.map(v => JSON.stringify(v.squares)).join(' ')}`);
    }
    const c = r.craters;
    if (c) say(`  ${c.landings} moves of the ground by the hand, each seen after a median of ${s(c.median_ms)} s, the worst ${s(c.worst_ms)} s${c.unseen ? `, ${c.unseen} not seen` : ''}`);
    const p = r.pending;
    if (p) say(`  while a version is on the way: ${p.median_fps} screens a second (median of ${p.screens}), 95 % within ${p.gap_95_ms} ms, ${p.mp_a_second} MP a second`);
    if (r.slow_ms !== null) say(`  longest slow frame ${r.slow_ms} ms: ${r.parts.join(', ')}`);
  }
}

/** `hits` (look.mjs): the page, the world, the scenarios, `OUT/hits.json` and the table. */
export async function hits(out, { set, world, flags, say }) {
  process.env.GALLIVM_PERF ??= LLVM_PASSES;
  const t0 = Date.now(), took = {}, lap = name => { took[name] = Date.now() - t0 - Object.values(took).reduce((a, b) => a + b, 0); };
  mkdirSync(out, { recursive: true });
  let file;
  if (flags.world) {
    mkdirSync(join(P.OUT, 'given'), { recursive: true });
    writeFileSync(join(P.OUT, 'given', basename(flags.world)), readFileSync(resolve(process.env.INIT_CWD ?? process.cwd(), flags.world)));
    file = `given/${basename(flags.world)}`;
  } else file = worlds(set.world, world, dates(world))[world.at];
  // (A flick in a forest finds no tree without the trees' programs.)
  const trees = flags.trees === 'yes' || flags.only?.split(',').includes('forest');
  P.site('hits', JSON.stringify(stubbed(P.builtShaders(), flags.true === 'yes' ? TRUE_PROGRAMS : trees ? TREE_PROGRAMS : [])));
  const { server, url } = await P.serve(), browser = await P.launch();
  lap('world, site, browser');
  const page = await P.open(browser, url, 'hits', file, { whole: SCREEN, scale: DPR });
  // (The first whole picture is the page's opening, on this machine's own clock: the card is pretended from here on.)
  await view(page, flags.at?.split(',').map(Number) ?? AT, CLOSE_MPP);
  await page.waitForFunction(() => window.__ew.map.settled(), null, { timeout: FIRST_MOST_MS, polling: 200 });
  lap('page open, first picture');
  const perMp = +(flags.speed ?? MS_PER_MP), screenMs = +(flags['screen-ms'] ?? SCREEN_MS), at = flags.at?.split(',').map(Number) ?? AT;
  await page.evaluate(card, { perMp, screenMs, lateMs: REAL_LATE_MS });
  await page.evaluate(watch);
  await page.evaluate(() => { const e = window.__ew; e.slowFrames(); e.setGod(true); e.setGear(0); e.hold(false); });
  if (flags.true === 'yes') {
    await pictures(page, await lab(browser), out, at);
    say(`took ${secs(Date.now() - t0)}: ${join(out, 'true.png')}${page.errors.length ? `; page errors: ${[...new Set(page.errors)].slice(0, 3).join(' | ')}` : ''}`);
    await browser.close();
    server.close();
    return;
  }
  const names = flags.only?.split(',') ?? Object.keys(SCENARIOS).filter(n => !SCENARIOS[n].asked), rows = [];
  for (const name of names) {
    if (!SCENARIOS[name]) throw new Error(`no scenario ${name} (${Object.keys(SCENARIOS).join(', ')})`);
    rows.push(tally(await play(page, name, SCENARIOS[name], at)));
    lap(name);
  }
  const played = await page.evaluate(() => window.__card);
  writeFileSync(join(out, 'hits.json'), JSON.stringify({ world: file, at, card: { ms_per_mp: perMp, screen_ms: screenMs, ...played }, scenarios: rows, took_ms: took, errors: [...new Set(page.errors)] }, null, 1));
  print(rows, say);
  say(`card: ${played.batches} batches, ${secs(played.pretend_ms)} of pretended work; ${played.late} landed late by this machine (over ${REAL_LATE_MS} ms)`);
  say(`\ntook ${secs(Date.now() - t0)}: ${Object.entries(took).map(([k, v]) => `${k} ${secs(v)}`).join(', ')}; ${join(out, 'hits.json')}${page.errors.length ? `; page errors: ${[...new Set(page.errors)].slice(0, 3).join(' | ')}` : ''}`);
  await browser.close();
  server.close();
}
