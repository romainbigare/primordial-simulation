// The picture tool: `npm run look -- <command>` (README.md).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, resolve, basename } from 'node:path';
import { execFileSync } from 'node:child_process';
import * as P from './page.mjs';
import { lab, numbers, same, sheet, changed, changedShare, blobs, ring, MIDDLE } from './lab.mjs';
import { worlds, dates } from './worlds.mjs';
import { maskShaders } from './mask.mjs';
import { PASSES, costShaders, counts } from './cost.mjs';
import { kinds, marks, persist } from './read.mjs';
import { killsOf } from './kills.mjs';

const SCENES = JSON.parse(readFileSync(new URL('./scenes.json', import.meta.url), 'utf8'));
/** The map's side by default, css pixels: small, as a picture is drawn in software here. */
const PX = 400;

const [cmd, ...rest] = process.argv.slice(2);
/** The words after the command: those not of a flag, and the flags' values (`--name value`). */
const flags = {}, words = [];
for (let i = 0; i < rest.length; i++) if (rest[i].startsWith('--')) flags[rest[i].slice(2)] = rest[++i]; else words.push(rest[i]);
const px = +(flags.px ?? PX);
/** The screen's pixels a css pixel the pictures are taken at (`--scale`, 1 by default). */
const scale = +(flags.scale ?? 1);
const say = (...a) => console.log(...a);
const secs = t0 => `${((Date.now() - t0) / 1000).toFixed(0)} s`;

/** The scene set named by `--scenes` (the first of scenes.json by default), its world's spec and the scenes kept by
 * `--only A,B`. */
function setOf() {
  const name = flags.scenes ?? Object.keys(SCENES.sets)[0], set = SCENES.sets[name];
  if (!set) throw new Error(`no scene set ${name} (scenes.json: ${Object.keys(SCENES.sets).join(', ')})`);
  const only = flags.only?.split(',');
  return { name, set, world: SCENES.worlds[set.world], scenes: set.scenes.filter(s => !only || only.includes(s.name)) };
}

/** The tool's server with the page of the current build and the builds `variants` ({ site: the JSON of its programs },
 * `page.site`), each in a browser of its own (`browsers`, by site; `browser` is the page's): a browser makes the
 * programs of all its pages on one thread, so the builds' programs are made side by side. */
async function start(variants = {}) {
  P.site('site');
  for (const [name, shaders] of Object.entries(variants)) P.site(name, shaders);
  const { server, url } = await P.serve(), sites = ['site', ...Object.keys(variants)];
  const browsers = Object.fromEntries(await Promise.all(sites.map(async name => [name, await P.launch()])));
  const stop = async () => { await Promise.all(Object.values(browsers).map(b => b.close())); server.close(); };
  return { server, url, browser: browsers.site, browsers, lab: await lab(browsers.site), stop };
}

/** The file name of a view's picture (`mpp` metres a css pixel). */
const fileOf = (scene, mpp) => `${scene.name}_${mpp}.png`;

/** `set OUT`: every scene and view of the set on the current build: the pictures, a contact sheet, numbers.json. */
async function set(out) {
  const t0 = Date.now(), { name, set, world, scenes } = setOf(), crowns = flags.crowns !== 'no';
  const at = worlds(set.world, world, dates(world))[world.at], s = await start(crowns ? { 'site-mask': maskShaders() } : {});
  mkdirSync(out, { recursive: true });
  const page = await P.open(s.browser, s.url, 'site', at, { px, scale }), maskPage = crowns ? await P.open(s.browsers['site-mask'], s.url, 'site-mask', at, { px, scale }) : null;
  if (world.step) for (const p of [page, maskPage]) if (p) await P.step(p, world.step);
  const result = { set: name, world: at, year: await P.year(page), px, scenes: {} }, items = [];
  for (const scene of scenes) {
    const r = result.scenes[scene.name] = { about: scene.about, at: scene.at, kinds: await kinds(page, scene.at), views: {} };
    say(`${scene.name} (${scene.about}) at ${scene.at}: ${r.kinds}`);
    const shots = [];
    if (scene.plumes) await P.plumes(page, scene.plumes);
    for (const mpp of scene.views ?? set.views) {
      const t = Date.now(), view = { x: scene.at[0], y: scene.at[1], mpp, ...scene.clock };
      await P.look(page, view);
      const { png, waited } = await P.shot(page, join(out, fileOf(scene, mpp)));
      let mask = null;
      if (maskPage) { await P.look(maskPage, view); mask = (await P.shot(maskPage, join(out, 'mask', fileOf(scene, mpp)))).png; }
      r.views[mpp] = { ...(await numbers(s.lab, png, { mask })), waited };
      shots.push({ mpp, png, mask });
      items.push({ label: `${scene.name} ${mpp} m/px`, png });
      say(`  ${mpp}: ${secs(t)} ${JSON.stringify(r.views[mpp])}`);
    }
    // Far against near on the same ground: the farther picture cut to the nearer one's ground.
    for (const [far, near] of shots.map((f, k) => [f, shots[k + 1]]).slice(0, -1)) {
      const keep = MIDDLE * near.mpp / far.mpp, a = await numbers(s.lab, far.png, { keep, mask: far.mask });
      const b = r.views[near.mpp];
      r.views[`${far.mpp}_on_${near.mpp}`] = { ...a, lightness_change: +(100 * (b.lightness - a.lightness) / a.lightness).toFixed(1), ...(a.crowns !== undefined ? { crowns_change: +(b.crowns - a.crowns).toFixed(1) } : {}) };
    }
    if (scene.plumes) await P.plumes(page, []);
  }
  result.errors = page.errors;
  writeFileSync(join(out, 'numbers.json'), JSON.stringify(result, null, 1));
  writeFileSync(join(out, 'sheet.png'), await sheet(s.lab, items, set.views.length * 2));
  await s.stop();
  say(`set ${name}: ${items.length} pictures in ${secs(t0)}, ${result.errors.length} page errors; ${join(out, 'sheet.png')}, ${join(out, 'numbers.json')}`);
}

/** The numbers files `compare` reads, of `set` and `cost`. */
const NUMBERS = ['numbers.json', 'cost.json'];

/** `compare OUT_A OUT_B`: the numbers side by side with their differences (of `set` and of `cost`, where both folders
 * hold them), and a sheet of each picture before beside after. */
async function compare(a, b) {
  const lines = [`${'view'.padEnd(26)} ${'number'.padEnd(17)} ${basename(a).padStart(10)} ${basename(b).padStart(10)} ${'diff'.padStart(8)}`];
  const items = [];
  for (const file of NUMBERS.filter(f => existsSync(join(a, f)) && existsSync(join(b, f)))) {
    const na = JSON.parse(readFileSync(join(a, file), 'utf8')), nb = JSON.parse(readFileSync(join(b, file), 'utf8'));
    for (const [scene, r] of Object.entries(na.scenes)) for (const [view, x] of Object.entries(r.views)) {
      const y = nb.scenes[scene]?.views[view];
      if (!y) continue;
      for (const [k, v] of Object.entries(x)) {
        if (k === 'waited') continue;
        const w = y[k], fmt = q => Array.isArray(q) ? q.join(' ') : String(q);
        const diff = Array.isArray(v) ? v.map((q, i) => +(w[i] - q).toFixed(2)).join(' ') : (w - v).toFixed(2);
        lines.push(`${`${scene} ${view}`.padEnd(26)} ${k.padEnd(17)} ${fmt(v).padStart(10)} ${fmt(w).padStart(10)} ${diff.padStart(8)}`);
      }
      const f = join(a, `${scene}_${view}.png`), g = join(b, `${scene}_${view}.png`);
      if (existsSync(f) && existsSync(g)) items.push({ label: `${scene} ${view}: ${basename(a)}`, png: readFileSync(f) }, { label: basename(b), png: readFileSync(g) });
    }
  }
  const table = lines.join('\n');
  say(table);
  writeFileSync(join(b, `compare_${basename(a)}.txt`), table + '\n');
  if (items.length) {
    const s = await start();
    writeFileSync(join(b, `compare_${basename(a)}.png`), await sheet(s.lab, items, 4));
    await s.stop();
    say(join(b, `compare_${basename(a)}.png`));
  }
}

/** `shot OUT.png --at X,Y --mpp M [--world FILE]`: one picture, of the set's world or a saved world. */
async function shot(out) {
  const t0 = Date.now(), { set, world } = setOf(), [x, y] = flags.at.split(',').map(Number);
  const s = await start();
  let at = worlds(set.world, world, dates(world))[world.at];
  if (flags.world) { mkdirSync(join(P.OUT, 'given'), { recursive: true }); writeFileSync(join(P.OUT, 'given', basename(flags.world)), readFileSync(flags.world)); at = `given/${basename(flags.world)}`; }
  const page = await P.open(s.browser, s.url, 'site', at, { px, scale });
  await P.look(page, { x, y, mpp: +flags.mpp });
  await P.shot(page, resolve(out));
  say(`${resolve(out)}: year ${(await P.year(page)).toFixed(2)}, ${secs(t0)}, ${page.errors.length} page errors`);
  await s.stop();
}

/** `sheet OUT.png COLS FILE...`: a contact sheet of pictures, each labelled with its name. */
async function sheetCmd(out, cols, ...files) {
  const s = await start();
  writeFileSync(out, await sheet(s.lab, files.map(f => ({ label: basename(f), png: readFileSync(f) })), +cols));
  await s.stop();
  say(resolve(out));
}

/** `years OUT`: the set's `years` scenes at its years' view, in each of the world's years at the same date, from saved
 * worlds a year apart; from each year to the next, the marks that stay, go and appear (`read.persist`), and the share
 * of the picture that stays (`lab.same`). */
async function years(out) {
  const t0 = Date.now(), { set, world } = setOf(), when = dates(world, true), saved = worlds(set.world, world, when);
  const scenes = set.scenes.filter(sc => set.years.includes(sc.name)), mpp = set.years_view;
  const s = await start();
  mkdirSync(out, { recursive: true });
  const page = await P.open(s.browser, s.url, 'site', saved[when[0]], { px, scale });
  const seen = Object.fromEntries(scenes.map(sc => [sc.name, []])), items = [];
  for (const [i, d] of when.entries()) {
    if (i > 0) await P.reopen(page, `${s.url}/${saved[d]}`);
    for (const sc of scenes) {
      await P.look(page, { x: sc.at[0], y: sc.at[1], mpp });
      const { png } = await P.shot(page, join(out, `${sc.name}_${d}.png`));
      seen[sc.name].push({ png, marks: await marks(page) });
      items.push({ label: `${sc.name} year ${d}`, png });
    }
    say(`year ${d}: ${secs(t0)}`);
  }
  const result = {}, mean = (rs, key) => +(rs.reduce((a, r) => a + r[key], 0) / rs.length).toFixed(1);
  for (const sc of scenes) {
    const ys = seen[sc.name], pairs = [];
    for (let k = 1; k < ys.length; k++) pairs.push({ ...persist(ys[k - 1].marks, ys[k].marks), pixels: (await same(s.lab, ys[k - 1].png, ys[k].png)).stay });
    result[sc.name] = { by_year: pairs, ...Object.fromEntries(['stay', 'other', 'go', 'appear', 'pixels'].map(key => [key, mean(pairs, key)])) };
  }
  writeFileSync(join(out, 'years.json'), JSON.stringify({ view: mpp, years: when, scenes: result, errors: page.errors }, null, 1));
  writeFileSync(join(out, 'years.png'), await sheet(s.lab, items, scenes.length));
  for (const [n, r] of Object.entries(result)) say(`${n}: marks stay ${r.stay} %, other ${r.other} %, go ${r.go} %, appear ${r.appear} %; pixels stay ${r.pixels} %`);
  await s.stop();
  say(`years: ${when.length} years in ${secs(t0)}, ${page.errors.length} page errors; ${join(out, 'years.png')}, ${join(out, 'years.json')}`);
}

/** A count picture is shown with each colour's level times these: red full at 510 texture reads, green at 64 noises,
 * blue at 32 photographs. */
const SHOW = [1, 4, 8];

/** `cost OUT`: each scene of the set drawn once at each of its cost views by the two counted builds (cost.mjs), the
 * ground's and the marks': per scene and build the mean, the 95th percentile and the most of each count a pixel
 * (texture reads, noise, photographs) and the % of pixels the colour cannot hold (`cost.json`); the count pictures
 * (each colour times `SHOW`), their sheet, and the counts as drawn in `OUT/raw/`. */
async function cost(out) {
  const t0 = Date.now(), { name, set, world, scenes } = setOf(), passes = Object.keys(PASSES);
  const at = worlds(set.world, world, dates(world))[world.at];
  const s = await start(Object.fromEntries(passes.map(pass => [`site-cost-${pass}`, costShaders(pass)])));
  mkdirSync(join(out, 'raw'), { recursive: true });
  const pages = {};
  for (const pass of passes) pages[pass] = await P.open(s.browsers[`site-cost-${pass}`], s.url, `site-cost-${pass}`, at, { px, scale });
  if (world.step) for (const pass of passes) await P.step(pages[pass], world.step);
  const result = { set: name, world: at, px, show: SHOW, scenes: {} }, items = [];
  for (const scene of scenes) {
    const r = result.scenes[scene.name] = { about: scene.about, at: scene.at, views: {} };
    if (scene.plumes) for (const pass of passes) await P.plumes(pages[pass], scene.plumes);
    for (const mpp of set.cost_views) for (const pass of passes) {
      const view = `${mpp}_${pass}`, file = `${scene.name}_${view}.png`;
      await P.look(pages[pass], { x: scene.at[0], y: scene.at[1], mpp });
      const { png } = await P.shot(pages[pass], join(out, 'raw', file)), c = await counts(s.lab, png, MIDDLE, SHOW);
      writeFileSync(join(out, file), c.seen);
      r.views[view] = Object.fromEntries(Object.entries(c.numbers).map(([k, q]) => [k, [q.mean, q.p95, q.most, q.clipped]]));
      items.push({ label: `${scene.name} ${mpp} m/px ${pass}`, png: c.seen });
      say(`${scene.name} ${view}: ${Object.entries(c.numbers).map(([k, q]) => `${k} ${q.mean} (p95 ${q.p95})`).join(', ')}`);
    }
    if (scene.plumes) for (const pass of passes) await P.plumes(pages[pass], []);
  }
  result.errors = passes.flatMap(pass => pages[pass].errors);
  writeFileSync(join(out, 'cost.json'), JSON.stringify(result, null, 1));
  writeFileSync(join(out, 'sheet.png'), await sheet(s.lab, items, passes.length * set.cost_views.length));
  await s.stop();
  say(`cost ${name}: ${items.length} pictures in ${secs(t0)}, ${result.errors.length} page errors; ${join(out, 'sheet.png')}, ${join(out, 'cost.json')}`);
}

/** The shares of the blend between two frames of the world `between` takes pictures at. */
const SHARES = [0, 0.25, 0.5, 0.75, 1];

/** `between OUT [--months 1] [--shares 0,0.25,...]`: the set's world opened at its date (rained on first where the set
 * has a `rain`), played `--months` months and
 * paused (`page.between`), and each scene of the set at each of its views at each share of the blend between the last two
 * frames (the page's clock held at it): `OUT/<scene>_<mpp>_s<share>.png`, and a contact sheet of each scene's view
 * (`OUT/<scene>_<mpp>.png`: the shares side by side). Use a world whose date stands where the thing to look at changes
 * (the world's `at`, made with `--snapshots-at`). */
async function between(out) {
  const t0 = Date.now(), { name, set, world, scenes } = setOf(), shares = flags.shares ? flags.shares.split(',').map(Number) : SHARES;
  const at = worlds(set.world, world, dates(world))[world.at], s = await start();
  mkdirSync(out, { recursive: true });
  const page = await P.open(s.browser, s.url, 'site', at, { px, scale });
  if (set.rain) await P.rain(page, set.rain);
  const blend = await P.between(page, +(flags.months ?? 1));
  say(`blend from year ${blend.from.toFixed(4)} to ${blend.to.toFixed(4)}`);
  const result = { set: name, world: at, blend, shares, px, scenes: {} };
  for (const scene of scenes) {
    result.scenes[scene.name] = { about: scene.about, at: scene.at };
    for (const mpp of scene.views ?? set.views) {
      const t = Date.now(), items = [];
      for (const share of shares) {
        await P.look(page, { x: scene.at[0], y: scene.at[1], mpp, share });
        const { png } = await P.shot(page, join(out, `${scene.name}_${mpp}_s${share}.png`));
        items.push({ label: `${scene.name} ${mpp} m/px share ${share}`, png });
      }
      writeFileSync(join(out, `${scene.name}_${mpp}.png`), await sheet(s.lab, items, items.length));
      say(`${scene.name} ${mpp}: ${secs(t)}`);
    }
  }
  result.errors = page.errors;
  writeFileSync(join(out, 'between.json'), JSON.stringify(result, null, 1));
  await s.stop();
  say(`between ${name}: ${secs(t0)}, ${result.errors.length} page errors; ${out}`);
}

/** The pictures of every scene and view of the set at each real time of `--times` (s; the first is the one the map is
 * drawn at, the rest are the light pass of the moving water's over it, or each drawn anew with `--redraw yes`), the
 * view standing still. Writes `OUT/<scene>_<mpp>_t<time>.png` and each view's times side by side in
 * `OUT/<scene>_<mpp>.png`; where `keep` is given, the pictures are returned for `anim`. */
async function times(out, keep = null) {
  const t0 = Date.now(), { name, set, world, scenes } = setOf(), at = worlds(set.world, world, dates(world))[world.at];
  const list = (flags.times ?? '0,0.25,0.5,1').split(',').map(Number), again = flags.redraw === 'yes', s = await start();
  mkdirSync(out, { recursive: true });
  const page = await P.open(s.browser, s.url, 'site', at, { px, scale });
  if (world.step) await P.step(page, world.step);
  for (const scene of scenes) for (const mpp of (scene.views ?? set.views).filter(m => !flags.views || flags.views.split(",").includes(String(m)))) {
    const items = [], file = k => join(out, `${scene.name}_${mpp}_t${list[k]}.png`);
    for (let k = 0; k < list.length; k++) {
      if (k === 0 || again) await P.look(page, { x: scene.at[0], y: scene.at[1], mpp, real: list[k] }); else await P.beatAt(page, list[k]);
      const { png } = await P.shot(page, file(k));
      items.push({ label: `${scene.name} ${mpp} m/px at ${list[k]} s`, png });
    }
    if (!keep) writeFileSync(join(out, `${scene.name}_${mpp}.png`), await sheet(s.lab, items, items.length));
    keep?.push({ scene: scene.name, mpp, files: list.map((_, k) => file(k)) });
    say(`${scene.name} ${mpp}: ${list.length} times`);
  }
  say(`times ${name}: ${secs(t0)}, ${page.errors.length} page errors; ${out}`);
  await s.stop();
}

/** `anim OUT [--scenes NAME] [--only A,B] [--views M,M] [--frames 10] [--dt 0.1]`: for each scene and view, the view standing still at
 * `--frames` real times `--dt` s apart (`times`) as an animation played in real time: `OUT/<scene>_<mpp>.gif` and `.webp`. */
async function anim(out) {
  const n = +(flags.frames ?? 10), dt = +(flags.dt ?? 0.1), made = [];
  flags.times = Array.from({ length: n }, (_, k) => +(k * dt).toFixed(3)).join(',');
  const frames = join(out, 'frames');
  await times(frames, made);
  for (const { scene, mpp, files } of made) {
    const stem = join(out, `${scene}_${mpp}`), list = join(out, `${scene}_${mpp}.txt`);
    writeFileSync(list, files.map(f => `file '${f}'\nduration ${dt}`).join('\n') + `\nfile '${files[files.length - 1]}'\n`);
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-vf', 'split[a][b];[a]palettegen[p];[b][p]paletteuse', '-loop', '0', `${stem}.gif`]);
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c:v', 'libwebp', '-lossless', '0', '-q:v', '85', '-loop', '0', `${stem}.webp`]);
    say(`${stem}.gif, .webp (${n} frames, ${dt} s apart)`);
  }
}

/** The frames of a kill's film, the share of the month the film runs over (the scene lasts under it: herd_marks.wgsl `kill_times`) and
 * the months played to find kills at most. */
/** The middle of the hunters world (squares: its size is 32), where the first close view is taken. */
const KILL_MIDDLE = 16;
/** The longest wait for the page to make the month's table of kills, ms (a frame takes up to a minute in software). */
const KILL_TABLE_MS = 300000;
/** The longest wait for one picture of the film to be whole, ms (a view full of animals in software). */
const KILL_SETTLE_MS = 900000;
/** The share of a view's pixels the animals must change for the view to show them (%). */
const KILL_SHOWN = 0.02;
const KILL_FRAMES = 25, KILL_FILM = [0, 0.96], KILL_MONTHS_MOST = 6;

/** Of the herds `seen` ({ role, share, k }), the kill to film: of those whose prey the animals show in, the one whose hunter stands nearest
 * to it (the hunter walks into the view the sooner); else the one whose prey shows most. */
function pickKill(seen) {
  const preys = seen.filter(v => v.role === 'prey'), shown = preys.filter(v => v.share >= KILL_SHOWN);
  return shown.length ? shown.reduce((a, c) => (c.k.apart < a.k.apart ? c : a)).k : preys.reduce((a, c) => (c.share > a.share ? c : a)).k;
}

/** `kills OUT [--frames 25]`: on the hunters world, the animals of the kills of one month. `OUT/hunters_0.1.png`: a small and a large hunter and
 * a small and a large plant-eater side by side at 0.1 m/px; `OUT/kill_0.1.gif` and `OUT/kill_1m.gif`: one kill, the camera still, `--frames`
 * frames through the month; each frame over a row of the animals alone (the pixels the animals change, magenta). Prints the ms a live
 * frame takes with and without the kills on screen. */
async function kills(out) {
  const t0 = Date.now(), { world } = { world: SCENES.worlds.hunters }, at = worlds('hunters', world, dates(world))[world.at], s = await start();
  mkdirSync(out, { recursive: true });
  const page = await P.open(s.browser, s.url, 'site', at, { px, scale }), n = +(flags.frames ?? KILL_FRAMES);
  const at0 = [KILL_MIDDLE, KILL_MIDDLE];
  let list = [];
  for (let m = 0; m < KILL_MONTHS_MOST && !list.length; m++) {
    await P.between(page, 1);
    await P.look(page, { x: at0[0], y: at0[1], mpp: 0.1, share: 1 });
    await page.waitForFunction(() => { const c = window.__ew.creatures; return c.table && !c.due; }, null, { timeout: KILL_TABLE_MS, polling: 500 });
    list = await killsOf(page);
  }
  if (!list.length) throw new Error(`no kill on the page in ${KILL_MONTHS_MOST} months`);
  say(`${list.length} kills on the page; nearest: ${list[0].hunterKind} -> ${list[0].preyKind}, ${list[0].apart.toFixed(0)} m apart`);
  const shotAt = async (x, y, mpp, share) => { await P.look(page, { x, y, mpp, share }); await P.settle(page, KILL_SETTLE_MS); return (await P.shot(page)).png; };
  // How much of a view the animals draw (% of its pixels, at share 0, the view without them drawn against it): a herd under trees or far from
  // its home as the tool works it out draws none, and a picture of none proves nothing.
  const bare = async fn => { await page.evaluate(() => { const c = window.__ew.creatures; window.__ew.__land = c.land; c.land = null; window.__ew.map.invalidate(); }); try { return await fn(); } finally { await page.evaluate(() => { window.__ew.creatures.land = window.__ew.__land; window.__ew.map.invalidate(); }); } };
  const shown = async ([x, y]) => { const png = await shotAt(x, y, 0.1, 0); return { png, share: await changedShare(s.lab, png, await bare(() => shotAt(x, y, 0.1, 0))) }; };
  const seen = [];
  for (const k of list) for (const role of ['hunter', 'prey']) seen.push({ k, role, kind: k[`${role}Kind`], len: k[role].len, ...(await shown(k[`${role}At`])) });
  say(seen.map(v => `${v.role} ${v.kind}: ${v.share}% of pixels`).join('\n'));
  // The kinds side by side: the smallest and largest hunter and plant-eater among the herds the animals show in.
  const pick = (role, more) => { const all = seen.filter(v => v.role === role), shows = all.filter(v => v.share >= KILL_SHOWN), from = shows.length ? shows : all; return from.reduce((a, c) => ((c.len > a.len) === more && c.len !== a.len ? c : a)); };
  const items = [['hunter', false], ['hunter', true], ['prey', false], ['prey', true]].map(([role, more]) => { const v = pick(role, more); return { label: `${role === 'hunter' ? 'hunter' : 'plant-eater'}: ${v.kind}`, png: v.png }; });
  writeFileSync(join(out, 'hunters_0.1.png'), await sheet(s.lab, items, 4));
  // The film of the kill `pickKill` finds: the camera on the prey (0.1 m/px) or the middle of the two (1 m/px).
  const k = pickKill(seen), cams = { '0.1': [0.1, k.preyAt], '1m': [1, [(k.preyAt[0] + k.hunterAt[0]) / 2, (k.preyAt[1] + k.hunterAt[1]) / 2]] };
  say(`the film: ${k.hunterKind} hunts ${k.preyKind}, ${k.apart.toFixed(0)} m apart`);
  for (const [name, [mpp, [x, y]]] of Object.entries(cams)) {
    const files = [];
    for (let i = 0; i < n; i++) {
      const share = KILL_FILM[0] + (KILL_FILM[1] - KILL_FILM[0]) * i / (n - 1);
      const png = await shotAt(x, y, mpp, share);
      await page.evaluate(() => { const c = window.__ew.creatures; window.__ew.__land = c.land; c.land = null; window.__ew.map.invalidate(); });
      const base = await shotAt(x, y, mpp, share);
      await page.evaluate(() => { window.__ew.creatures.land = window.__ew.__land; window.__ew.map.invalidate(); });
      // The same view with the kills out of the table: what the png draws that this does not is the scene of the kill, the hunter and its prey.
      await page.evaluate(() => { const t = window.__ew.creatures.table; window.__ew.__kills = t.kills; t.kills = new Map(); window.__ew.map.invalidate(); });
      const plain = await shotAt(x, y, mpp, share);
      await page.evaluate(() => { window.__ew.creatures.table.kills = window.__ew.__kills; window.__ew.map.invalidate(); });
      const marked = await ring(s.lab, png, await blobs(s.lab, png, plain, base));
      const alone = await changed(s.lab, png, base);
      const file = join(out, 'frames', `kill_${name}_${String(i).padStart(2, '0')}.png`);
      mkdirSync(join(out, 'frames'), { recursive: true });
      writeFileSync(file, await sheet(s.lab, [{ label: `${k.hunterKind} hunts ${k.preyKind}, ${mpp} m/px, share ${share.toFixed(2)}, rings: the kill's animals`, png: marked }, { label: `animals only, ${(await changedShare(s.lab, png, base))}% of pixels`, png: alone }], 1));
      files.push(file);
    }
    const dt = 0.2, list2 = join(out, `kill_${name}.txt`);
    writeFileSync(list2, files.map(f => `file '${f}'\nduration ${dt}`).join('\n') + `\nfile '${files[files.length - 1]}'\n`);
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list2, '-vf', 'split[a][b];[a]palettegen[p];[b][p]paletteuse', '-loop', '0', join(out, `kill_${name}.gif`)]);
    say(`${join(out, `kill_${name}.gif`)} (${n} frames)`);
  }
  // The cost: ms a live frame takes with the kills on screen and with them out of the table, the same view and share.
  const cost = async () => page.evaluate(async () => {
    const e = window.__ew, N = 20; const t = []; for (let i = 0; i < N; i++) { e.map.invalidate(); const a = performance.now(); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); t.push(performance.now() - a); }
    t.sort((a, b) => a - b); return t[N >> 1];
  });
  await P.look(page, { x: k.preyAt[0], y: k.preyAt[1], mpp: 0.1, share: 0.5 });
  const withKills = await cost();
  await page.evaluate(() => { const t = window.__ew.creatures.table; window.__ew.__kills = t.kills; t.kills = new Map(); });
  const without = await cost();
  say(`ms a frame, median of 20: ${withKills.toFixed(0)} with kills on screen, ${without.toFixed(0)} without (software GL)`);
  say(`${page.errors.length} page errors; ${secs(t0)}; ${out}`);
  await s.stop();
}

const COMMANDS = { kills, set, compare, shot, sheet: sheetCmd, years, cost, between, times: out => times(out), anim };
if (!COMMANDS[cmd]) { say('usage: npm run look -- set|compare|shot|sheet|years|cost|between|times|anim|kills ... (web/look/README.md)'); process.exit(2); }
// (npm runs the tool in web/: paths are read from where the command was typed, `INIT_CWD`.)
const here = process.env.INIT_CWD ?? process.cwd();
await COMMANDS[cmd](...words.map((w, i) => (cmd === 'sheet' && i === 1 ? w : resolve(here, w))));
