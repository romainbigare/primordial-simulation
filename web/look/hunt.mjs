// The kills of a month as pictures (look.mjs `kills`): the hunters beside the plant-eaters, the film of one kill (the hunter walks in, the
// prey runs and is gone, the hunter stands at the kill) with the hunter and the prey told apart, a hunter the trees hide in part, and what a
// frame costs with the kills on screen. Two pages stand on the same world: the page itself, and one built from the roles' programs (roles.mjs),
// in which the hunters are red and the prey magenta; both are moved in step, so a view is the same in both.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import * as P from './page.mjs';
import { sheet, blobs, roles } from './lab.mjs';
import { killsOf, locate, take, trio, without } from './kills.mjs';

/** The middle of the hunters world (squares: its size is 32), where the first close view is taken. */
const MIDDLE = 16;
/** The months played at most to find kills, and the longest wait for the page to make the month's table of kills, ms (a frame takes up to a minute in
 * software). */
const MONTHS_MOST = 6, TABLE_MS = 300000;
/** The views of the film, m a css px, and the view the scenes are looked for in (a wide one, that holds the whole scene). */
const VIEWS = [0.02, 0.05], FIND_MPP = 0.1;
/** The shares of the gap a hunter is looked for over its prey: after the prey is taken (at the latest 0.48) and before the hunter has eaten and
 * gone back (at the earliest 0.35 + 0.14; lib/herd_marks.wgsl `kill_times`), it stands there. */
const EATING = [0.5, 0.46, 0.42];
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

/** Where the hunter of kill `k` stands as it eats, and at which of `EATING` it does (squares; the share): from the scene's largest blob in a wide view;
 * null where none shows. */
async function hunterAt(page, lab, k) {
  const width = await page.evaluate(() => document.getElementById('cv').clientWidth);
  for (const share of EATING) {
    const t = await trio(page, k.preyAt, FIND_MPP, share), [b] = await blobs(lab, t.png, t.plain, t.bare);
    if (b) return { share, at: k.preyAt.map((v, i) => v + ((i ? b.y : b.x) - width / 2) * FIND_MPP / k.cellM) };
  }
  return null;
}

/** Where an animal of the herd at `at` stands (squares), from the largest blob the animals draw in a wide view before the gap: null where none shows. */
async function animalAt(page, lab, at, cellM) {
  const png = await take(page, at, FIND_MPP, 0), bare = await without(page, 'animals', () => take(page, at, FIND_MPP, 0)), [b] = await blobs(lab, png, bare, bare);
  const width = await page.evaluate(() => document.getElementById('cv').clientWidth);
  return b ? at.map((v, i) => v + ((i ? b.y : b.x) - width / 2) * FIND_MPP / cellM) : null;
}

/** The kinds of animals side by side, each in a view of `mpp` centred on one of them: of the hunters and the plant-eaters of the kills, the
 * smallest and the largest kind of each; one panel for each that shows. */
async function kinds(page, lab, list, where, mpp) {
  const items = [], once = (all, key) => [...new Map(all.map(v => [v.name, v])).values()].sort((a, b) => a[key] - b[key]);
  const ends = all => (all.length > 1 ? [all[0], all[all.length - 1]] : all);
  const hunters = ends(once(list.filter(k => where.get(k)).map(k => ({ k, name: k.hunterKind.split(' ')[0], len: k.hunter.len })), 'len'));
  for (const { k } of hunters) {
    const eats = await hunterAt(page, lab, k);
    if (eats) items.push({ label: `hunter: ${k.hunterKind}, ${mpp} m/px`, png: await take(page, eats.at, mpp, eats.share) });
  }
  for (const { k } of ends(once(list.map(k => ({ k, name: k.preyAdultKind.split(' ')[0], len: k.prey.len })), 'len'))) {
    const at = await animalAt(page, lab, k.preyAt, k.cellM);
    if (at) items.push({ label: `plant-eater: ${k.preyAdultKind}, ${mpp} m/px`, png: await take(page, at, mpp, 0) });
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
  const items = await kinds(page, lab, list, where, VIEWS[0]);
  writeFileSync(join(out, `hunters_${VIEWS[0]}.png`), await sheet(lab, items, items.length));
  const k = found.reduce((a, c) => (where.get(c).n > where.get(a).n ? c : a)), site = where.get(k).at;
  say(`the film: ${k.hunterKind} hunts ${k.preyKind}`);
  for (const mpp of VIEWS) {
    const counts = await film({ page, tint }, lab, k, site, mpp, n, out);
    say(`${mpp} m/px, pixels by share of the gap (hunter/prey): ${counts.map(c => `${c.share}:${c.hunter}/${c.prey}`).join(' ')}`);
    say(`${join(out, `kill_${mpp}.gif`)}`);
  }
  // A hunter the trees hide in part: of the hunters that show, the one whose red pixels are fewest, in a view at the kill.
  const seen = [];
  for (const c of found) {
    const eats = await hunterAt(page, lab, c);
    if (!eats) continue;
    const png = await take(page, eats.at, VIEWS[0], eats.share), bare = await without(page, 'animals', () => take(page, eats.at, VIEWS[0], eats.share));
    seen.push({ c, png, row: await roles(lab, await take(tint, eats.at, VIEWS[0], eats.share), png, bare) });
  }
  const hid = seen.filter(v => v.row.hunter > 0).reduce((a, v) => (v.row.hunter < a.row.hunter ? v : a));
  writeFileSync(join(out, `hunter_hidden_${VIEWS[0]}.png`), await sheet(lab, [{ label: `${hid.c.hunterKind} at its kill, ${VIEWS[0]} m/px`, png: hid.png }, { label: `animals only: hunter red ${hid.row.hunter} px, others grey`, png: hid.row.png }], 2));
  say(`hunters at ${VIEWS[0]} m/px, red pixels: ${seen.map(v => `${v.c.hunterKind} ${v.row.hunter}`).join(', ')}`);
  const ms = await cost(page, site, VIEWS[0]);
  say(`ms a frame at ${VIEWS[0]} m/px, median of ${COST_FRAMES}: ${ms.with.toFixed(0)} with the kill on screen, ${ms.without.toFixed(0)} without (software GL)`);
  const errors = [...page.errors, ...tint.errors], other = errors.filter(e => !/has not finished a frame of the map/.test(e));
  say(`${errors.length} page errors, ${other.length} of them other than a software card's slow frames${other.length ? `: ${[...new Set(other)].map(e => e.slice(0, 160)).join(' | ')}` : ''}`);
}
