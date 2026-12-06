// The kills of a month as pictures (look.mjs `kills`): the hunters beside the plant-eaters, the film of one kill (the hunter walks in, the
// prey runs and is gone, the hunter stands at the kill) with the hunter and the prey told apart, a hunter the trees hide in part, and what a
// frame costs with the kills on screen. Two pages stand on the same world: the page itself, and one built from the roles' programs (roles.mjs),
// in which the hunters are red and the prey magenta; both are moved in step, so a view is the same in both.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import * as P from './page.mjs';
import { sheet, blobs, roles } from './lab.mjs';
import { killsOf, locate, take, without } from './kills.mjs';

/** The middle of the hunters world (squares: its size is 32), where the first close view is taken. */
const MIDDLE = 16;
/** The months played at most to find kills, and the longest wait for the page to make the month's table of kills, ms (a frame takes up to a minute in
 * software). */
const MONTHS_MOST = 6, TABLE_MS = 300000;
/** The views of the film, m a css px, and the view the scenes are looked for in (a wide one, that holds the whole scene). */
const VIEWS = [0.02, 0.05], FIND_MPP = 0.1;
/** The shares of the gap a hunter is looked for at its kill: after the prey is taken (at the latest 0.48; lib/herd_walks.wgsl `kill_times`) it
 * stays there until the gap ends. */
const EATING = [0.5, 0.7, 0.9];
/** The shares of the gap the film runs over. */
const FILM = [0, 0.96];
/** The most herds whose kills the tool looks for the scene of, and the seconds each frame of the film lasts. */
const CANDIDATES = 8, FRAME_S = 0.2;
/** The frames of the cost's median. */
const COST_FRAMES = 20;

/** Both pages hide the herds' badges and rings: they are drawn over the animals and are no part of the map. */
const hide = pages => Promise.all(pages.map(p => p.evaluate(() => { window.__ew.herdMarks.badges = false; })));

/** The kills of a month: both pages play months until the first holds kills, and look at the middle of the map to make their tables. Each kill
 * once for each herd of prey and of hunters in a square (its kills stand near each other), the nearest `CANDIDATES`. */
async function monthOfKills(page, tint) {
  let list = [];
  for (let m = 0; m < MONTHS_MOST && !list.length; m++) {
    for (const p of [page, tint]) {
      await P.between(p, 1);
      await P.look(p, { x: MIDDLE, y: MIDDLE, mpp: FIND_MPP, share: 1 });
      await p.waitForFunction(() => { const c = window.__ew.creatures; return c.table && !c.due; }, null, { timeout: TABLE_MS, polling: 500 });
    }
    list = await killsOf(page);
  }
  if (!list.length) throw new Error(`no kill on the page in ${MONTHS_MOST} months`);
  const each = new Map(list.map(k => [`${k.sx}:${k.sy}:${k.preyRow}:${k.hunterRow}`, k]).reverse());
  return [...each.values()].sort((a, b) => a.apart - b.apart).slice(0, CANDIDATES);
}

/** Where animal `role` ('hunter' or 'prey') of kill `k` stands at `share` of the gap (squares), and its pixels, from its red or magenta pixels in the
 * roles' page in a wide view; null where none shows. */
async function whereAt({ page, tint }, lab, k, share, role) {
  const width = await page.evaluate(() => document.getElementById('cv').clientWidth), shot = await take(tint, k.preyAt, FIND_MPP, share);
  const row = await roles(lab, shot, shot, shot), px = row[`${role}At`];
  return px ? { n: row[role], at: k.preyAt.map((v, i) => v + (px[i] - width / 2) * FIND_MPP / k.cellM) } : null;
}

/** Where the hunter of kill `k` stands at its kill, and at which of `EATING`: null where none shows. */
async function hunterAt(pages, lab, k) {
  for (const share of EATING) {
    const found = await whereAt(pages, lab, k, share, 'hunter');
    if (found) return { share, at: found.at };
  }
  return null;
}

/** The view of `mpp` m a pixel centred at `at` (squares) at `share` of the gap, as a picture of the page and its roles' row. */
async function seenAt({ page, tint }, lab, at, mpp, share) {
  const png = await take(page, at, mpp, share), bare = await without(page, 'animals', () => take(page, at, mpp, share));
  return { png, row: await roles(lab, await take(tint, at, mpp, share), png, bare) };
}

/** The kinds of animals side by side, each in a view of `mpp` centred on one of them: of the hunters and the plant-eaters of the kills, the
 * smallest and the largest kind of each; one panel for each that shows, of the member of the kind that stands in the openest ground (most of
 * its pixels showing, the trees hiding the fewest). */
async function kinds(pages, lab, list, where, mpp) {
  const items = [], group = (all, name, len) => [...all.reduce((m, k) => m.set(name(k), [...(m.get(name(k)) ?? []), k]), new Map()).values()].sort((a, b) => len(a[0]) - len(b[0]));
  const ends = all => (all.length > 1 ? [all[0], all[all.length - 1]] : all);
  const panel = async (label, ks, role, locate, share) => {
    let best = null;
    for (const k of ks) {
      const at = await locate(k);
      if (!at) continue;
      const seen = await seenAt(pages, lab, at.at, mpp, share ?? at.share);
      if (!best || seen.row[role] > best.row[role]) best = { ...seen, k };
    }
    if (best) items.push({ label: label(best.k, best.row[role]), png: best.png });
  };
  for (const ks of ends(group(list.filter(k => where.get(k)), k => k.hunterKind.split(' ')[0], k => k.hunter.len))) {
    await panel((k, n) => `hunter: ${k.hunterKind}, ${mpp} m/px, ${n} px`, ks, 'hunter', k => hunterAt(pages, lab, k));
  }
  for (const ks of ends(group(list, k => k.preyAdultKind.split(' ')[0], k => k.prey.len))) {
    await panel((k, n) => `plant-eater: ${k.preyAdultKind}, ${mpp} m/px, ${n} px`, ks, 'prey', k => whereAt(pages, lab, k, 0, 'prey'), 0);
  }
  return items;
}

/** The film of kill `k` at its scene `site` in a view of `mpp` m a pixel, `n` frames over `FILM`: each frame the picture over a row of the animals
 * alone (the hunter red, the prey magenta, the others grey). Writes the frames and `kill_<mpp>.gif` under `out`; returns the pixels of the hunter
 * and of the prey in each frame. */
async function film(pages, lab, k, site, mpp, n, out) {
  const { page, tint } = pages, files = [], counts = [];
  mkdirSync(join(out, 'frames'), { recursive: true });
  for (let i = 0; i < n; i++) {
    const share = FILM[0] + (FILM[1] - FILM[0]) * i / (n - 1);
    const png = await take(page, site, mpp, share), bare = await without(page, 'animals', () => take(page, site, mpp, share)), tinted = await take(tint, site, mpp, share);
    const row = await roles(lab, tinted, png, bare), file = join(out, 'frames', `kill_${mpp}_${String(i).padStart(2, '0')}.png`);
    writeFileSync(file, await sheet(lab, [{ label: `${k.hunterKind} hunts ${k.preyKind}, share ${share.toFixed(2)}`, png },
      { label: `hunter ${row.hunter} px red, prey ${row.prey} px magenta`, png: row.png }], 1));
    files.push(file);
    counts.push({ share: +share.toFixed(2), hunter: row.hunter, prey: row.prey });
  }
  const list = join(out, `kill_${mpp}.txt`);
  writeFileSync(list, files.map(f => `file '${f}'\nduration ${FRAME_S}`).join('\n') + `\nfile '${files[files.length - 1]}'\n`);
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-vf', 'split[a][b];[a]palettegen[p];[b][p]paletteuse', '-loop', '0', join(out, `kill_${mpp}.gif`)]);
  return counts;
}

/** The ms a frame takes (the median of `COST_FRAMES`) in the view at `site`, with the kills on screen and with the table's kills left out. */
async function cost(page, site, mpp) {
  await P.look(page, { x: site[0], y: site[1], mpp, share: EATING[1] });
  const median = () => page.evaluate(async N => {
    const e = window.__ew, t = [];
    for (let i = 0; i < N; i++) { e.map.invalidate(); const a = performance.now(); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); t.push(performance.now() - a); }
    return t.sort((a, b) => a - b)[N >> 1];
  }, COST_FRAMES);
  return { with: await median(), without: await without(page, 'kills', median) };
}

/** `kills`: the pictures of the kills of a month under `out`, as `look.mjs` says. `s` is the tool's server and browsers (`start`), `at` the world's
 * file; returns the lines to print. */
export async function hunt(s, at, { px, scale, n, out, say }) {
  mkdirSync(out, { recursive: true });
  const page = await P.open(s.browser, s.url, 'site', at, { px, scale }), tint = await P.open(s.browsers['site-roles'], s.url, 'site-roles', at, { px, scale });
  await hide([page, tint]);
  const list = await monthOfKills(page, tint), lab = s.lab, where = new Map();
  say(`${list.length} herds kill; nearest: ${list[0].hunterKind} -> ${list[0].preyKind}, ${list[0].apart.toFixed(0)} m apart`);
  for (const k of list) where.set(k, await locate(page, lab, k, FIND_MPP));
  say(list.map(k => `${k.hunterKind} hunts ${k.preyKind}: ${k.apart.toFixed(0)} m apart, scene ${where.get(k) ? `found, ${where.get(k).n} px` : 'not seen'}`).join('\n'));
  const found = list.filter(k => where.get(k));
  if (!found.length) throw new Error('the scene of no kill shows in its view');
  const pages = { page, tint }, items = await kinds(pages, lab, list, where, VIEWS[0]);
  writeFileSync(join(out, `hunters_${VIEWS[0]}.png`), await sheet(lab, items, items.length));
  // The film's kill: of those whose hunter shows before the gap's first moments and at its end, the scene that draws most; its camera is the middle
  // of the two places, so the hunter stays in the view from its start to its kill.
  const ends = new Map();
  for (const c of found) {
    const [first, last] = [await whereAt(pages, lab, c, FILM[0], 'hunter'), await whereAt(pages, lab, c, FILM[1], 'hunter')];
    if (first && last) ends.set(c, first.at.map((v, i) => (v + last.at[i]) / 2));
  }
  const whole = found.filter(c => ends.has(c)), k = (whole.length ? whole : found).reduce((a, c) => (where.get(c).n > where.get(a).n ? c : a));
  const site = ends.get(k) ?? where.get(k).at;
  say(`the film: ${k.hunterKind} hunts ${k.preyKind}${ends.has(k) ? '' : ' (the hunter is not seen at both ends of the gap)'}`);
  for (const mpp of VIEWS) {
    const counts = await film(pages, lab, k, site, mpp, n, out);
    say(`${mpp} m/px, pixels by share of the gap (hunter/prey): ${counts.map(c => `${c.share}:${c.hunter}/${c.prey}`).join(' ')}`);
    say(`${join(out, `kill_${mpp}.gif`)}`);
  }
  // A hunter the trees hide in part: of the hunters that show, the one whose red pixels are fewest, in a view at the kill.
  const seen = [];
  for (const c of found) {
    const eats = await hunterAt(pages, lab, c);
    if (eats) seen.push({ c, ...await seenAt(pages, lab, eats.at, VIEWS[0], eats.share) });
  }
  const hid = seen.filter(v => v.row.hunter > 0).reduce((a, v) => (v.row.hunter < a.row.hunter ? v : a));
  writeFileSync(join(out, `hunter_hidden_${VIEWS[0]}.png`), await sheet(lab, [{ label: `${hid.c.hunterKind} at its kill, ${VIEWS[0]} m/px`, png: hid.png }, { label: `animals only: hunter red ${hid.row.hunter} px, others grey`, png: hid.row.png }], 2));
  say(`hunters at ${VIEWS[0]} m/px, red pixels: ${seen.map(v => `${v.c.hunterKind} ${v.row.hunter}`).join(', ')}`);
  const ms = await cost(page, site, VIEWS[0]);
  say(`ms a frame at ${VIEWS[0]} m/px, median of ${COST_FRAMES}: ${ms.with.toFixed(0)} with the kill on screen, ${ms.without.toFixed(0)} without (software GL)`);
  const errors = [...page.errors, ...tint.errors], other = errors.filter(e => !/has not finished a frame of the map/.test(e));
  say(`${errors.length} page errors, ${other.length} of them other than a software card's slow frames${other.length ? `: ${[...new Set(other)].map(e => e.slice(0, 160)).join(' | ')}` : ''}`);
}
