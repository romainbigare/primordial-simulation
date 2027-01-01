// The picture tool: `npm run look -- <command>` (README.md).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { sceneData } from './scene-data.mjs';
import { join, resolve, basename } from 'node:path';
import * as P from './page.mjs';
import { lab, numbers, same, sheet, MIDDLE } from './lab.mjs';
import { worlds, dates } from './worlds.mjs';
import { maskShaders } from './mask.mjs';
import { PASSES, costShaders, counts } from './cost.mjs';
import { kinds, marks, persist } from './read.mjs';
import { chase } from './chase.mjs';
import { bodies } from './bodies.mjs';
import { encode } from './encode.mjs';
import { film } from './film.mjs';
import { bench } from './bench.mjs';
import { play } from './play.mjs';
import { godPlay } from './god-play.mjs';
import { ground } from './ground.mjs';
import { hits } from './hits.mjs';
import { gesture } from './gesture.mjs';
import { half } from './half.mjs';
import { ladder } from './ladder.mjs';
import { trees } from './trees.mjs';
import { month } from './month.mjs';
import { diff } from './diff.mjs';
import { season } from './season.mjs';
import { tour } from './tour.mjs';

const SCENES = sceneData();
/** The map's side by default, css pixels: small, as a picture is drawn in software here. */
const PX = 400;
/** The map's side of the season set's pictures, css pixels. */
const SEASON_PX = 160;
/** The scene set of `season` where `--scenes` does not name one. */
const SEASON_SET = 'card_season';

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
function setOf(name = flags.scenes ?? Object.keys(SCENES.sets)[0]) {
  const named = SCENES.sets[name];
  if (!named) throw new Error(`no scene set ${name} (scenes.json: ${Object.keys(SCENES.sets).join(', ')})`);
  // (A set with `like` takes the views and scenes of the set it names, and its own world.)
  const set = named.like ? { ...SCENES.sets[named.like], ...named } : named;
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
  const views = flags.views?.split(',').map(Number).sort((a, b) => b - a);
  if (views?.some(m => !Number.isFinite(m) || m <= 0)) throw new Error('--views needs positive metres per pixel');
  const at = worlds(set.world, world, dates(world))[world.at], s = await start(crowns ? { 'site-mask': maskShaders() } : {});
  mkdirSync(out, { recursive: true });
  const months = world.step ?? 1, page = await P.open(s.browser, s.url, 'site', at, { px, scale, months }), maskPage = crowns ? await P.open(s.browsers['site-mask'], s.url, 'site-mask', at, { px, scale, months }) : null;
  const result = { set: name, world: at, year: await P.year(page), px, scenes: {} }, items = [];
  for (const scene of scenes) {
    const r = result.scenes[scene.name] = { about: scene.about, at: scene.at, kinds: await kinds(page, scene.at), views: {} };
    say(`${scene.name} (${scene.about}) at ${scene.at}: ${r.kinds}`);
    if (scene.clock) r.clock = scene.clock;
    const shots = [];
    if (scene.plumes) await P.plumes(page, scene.plumes);
    for (const mpp of views ?? scene.views ?? set.views) {
      const t = Date.now(), view = { x: scene.at[0], y: scene.at[1], mpp, ...scene.clock };
      await P.look(page, view);
      const { png, waited } = await P.shot(page, join(out, fileOf(scene, mpp)));
      let mask = null;
      if (maskPage) { await P.look(maskPage, view); mask = (await P.shot(maskPage, join(out, 'mask', fileOf(scene, mpp)))).png; }
      const memory = await page.evaluate(() => window.__ew.map.st.gpu.memory());
      r.views[mpp] = { ...(await numbers(s.lab, png, { mask })), waited, gpu_mb: +(memory.reduce((n, [, b]) => n + b, 0) / 2 ** 20).toFixed(1) };
      say(`  gpu memory by label, MB: ${memory.map(([label, b]) => `${label} ${(b / 2 ** 20).toFixed(1)}`).join(', ')}`);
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
  writeFileSync(join(out, 'sheet.png'), await sheet(s.lab, items, views?.length ?? set.views.length * 2));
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

/** A still at a chosen presentation time. A supplied snapshot needs no generated world. */
async function shot(out) {
  const t0 = Date.now(), { set, world } = setOf(), [x, y] = flags.at.split(',').map(Number);
  const real = Number(flags.real ?? 0), months = Number(flags.months ?? world.step ?? 1);
  if (!Number.isFinite(real) || real < 0) throw new Error('--real needs nonnegative seconds');
  if (!Number.isInteger(months) || months < 0) throw new Error('--months needs a nonnegative whole number');
  let at;
  if (flags.world) {
    mkdirSync(join(P.OUT, 'given'), { recursive: true });
    at = `given/${basename(flags.world)}`;
    writeFileSync(join(P.OUT, at), readFileSync(flags.world));
  } else at = worlds(set.world, world, dates(world))[world.at];
  const s = await start();
  try {
    const page = await P.open(s.browser, s.url, 'site', at, { px, scale, months });
    await P.look(page, { x, y, mpp: +flags.mpp, real });
    await P.shot(page, resolve(out));
    say(`${resolve(out)}: year ${(await P.year(page)).toFixed(2)}, clock ${real} s, ${secs(t0)}, ${page.errors.length} page errors`);
  } finally { await s.stop(); }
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
  const page = await P.open(s.browser, s.url, 'site', saved[when[0]], { px, scale, months: world.step ?? 1 });
  const seen = Object.fromEntries(scenes.map(sc => [sc.name, []])), items = [];
  for (const [i, d] of when.entries()) {
    if (i > 0) await P.reopen(page, `${s.url}/${saved[d]}`, world.step ?? 1);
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

/** `cost OUT [--views M,M] [--passes ground,...]`: each scene of the set drawn once at each of its cost views (or `--views`) by the counted builds (cost.mjs), the
 * ground's, the marks' and the animals': per scene and build the mean, the 95th percentile and the most of each count a pixel
 * (texture reads, noise, photographs), the % of pixels the colour cannot hold and the % of pixels drawn (`cost.json`); the count pictures
 * (each colour times `SHOW`), their sheet, and the counts as drawn in `OUT/raw/`. */
async function cost(out) {
  const t0 = Date.now(), { name, set, world, scenes } = setOf(), passes = flags.passes ? flags.passes.split(',') : Object.keys(PASSES), views = flags.views ? flags.views.split(',').map(Number) : set.cost_views;
  const at = worlds(set.world, world, dates(world))[world.at];
  const s = await start(Object.fromEntries(passes.map(pass => [`site-cost-${pass}`, costShaders(pass)])));
  mkdirSync(join(out, 'raw'), { recursive: true });
  const pages = {};
  for (const pass of passes) pages[pass] = await P.open(s.browsers[`site-cost-${pass}`], s.url, `site-cost-${pass}`, at, { px, scale, months: world.step ?? 1 });
  const result = { set: name, world: at, px, show: SHOW, scenes: {} }, items = [];
  for (const scene of scenes) {
    const r = result.scenes[scene.name] = { about: scene.about, at: scene.at, views: {} };
    if (scene.plumes) for (const pass of passes) await P.plumes(pages[pass], scene.plumes);
    for (const mpp of views) for (const pass of passes) {
      const view = `${mpp}_${pass}`, file = `${scene.name}_${view}.png`;
      await P.look(pages[pass], { x: scene.at[0], y: scene.at[1], mpp });
      const { png } = await P.shot(pages[pass], join(out, 'raw', file)), c = await counts(s.lab, png, MIDDLE, SHOW);
      writeFileSync(join(out, file), c.seen);
      r.views[view] = { ...Object.fromEntries(Object.entries(c.numbers).map(([k, q]) => [k, [q.mean, q.p95, q.most, q.clipped]])), drawn: c.drawn };
      items.push({ label: `${scene.name} ${mpp} m/px ${pass}`, png: c.seen });
      say(`${scene.name} ${view}: ${Object.entries(c.numbers).map(([k, q]) => `${k} ${q.mean} (p95 ${q.p95})`).join(', ')}, drawn ${c.drawn} %`);
    }
    if (scene.plumes) for (const pass of passes) await P.plumes(pages[pass], []);
  }
  result.errors = passes.flatMap(pass => pages[pass].errors);
  writeFileSync(join(out, 'cost.json'), JSON.stringify(result, null, 1));
  writeFileSync(join(out, 'sheet.png'), await sheet(s.lab, items, passes.length * views.length));
  await s.stop();
  say(`cost ${name}: ${items.length} pictures in ${secs(t0)}, ${result.errors.length} page errors; ${join(out, 'sheet.png')}, ${join(out, 'cost.json')}`);
}

/** The shares of the blend between two frames of the world `between` takes pictures at. */
const SHARES = [0, 0.25, 0.5, 0.75, 1];

/** `between OUT [--months 1] [--shares 0,0.25,...]`: the set's world opened at its date (rained on first where the set
 * has a `rain`), played `--months` months and
 * held (`page.between`), and each scene of the set at each of its views at each share of the blend between the last two
 * frames (the page's clock held at it): `OUT/<scene>_<mpp>_s<share>.png`, and a contact sheet of each scene's view
 * (`OUT/<scene>_<mpp>.png`: the shares side by side). Use a world whose date stands where the thing to look at changes
 * (the world's `at`, made with `--snapshots-at`). */
async function between(out) {
  const t0 = Date.now(), { name, set, world, scenes } = setOf(), shares = flags.shares ? flags.shares.split(',').map(Number) : SHARES;
  const at = worlds(set.world, world, dates(world))[world.at], s = await start();
  mkdirSync(out, { recursive: true });
  const page = await P.open(s.browser, s.url, 'site', at, { px, scale, months: 0 });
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
 * drawn at, the rest sample the screen's current field, or each drawn anew with `--redraw yes`), the
 * view standing still. Writes `OUT/<scene>_<mpp>_t<time>.png` and each view's times side by side in
 * `OUT/<scene>_<mpp>.png`; where `keep` is given, the pictures are returned for `anim`. */
async function times(out, keep = null) {
  const t0 = Date.now(), { name, set, world, scenes } = setOf(), at = worlds(set.world, world, dates(world))[world.at];
  const list = (flags.times ?? '0,0.25,0.5,1').split(',').map(Number), again = flags.redraw === 'yes', s = await start();
  mkdirSync(out, { recursive: true });
  const page = await P.open(s.browser, s.url, 'site', at, { px, scale, months: world.step ?? 1 });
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
    const stem = join(out, `${scene}_${mpp}`);
    encode(files.map(file => ({ file, dt })), stem);
    say(`${stem}.gif, .webp (${n} frames, ${dt} s apart)`);
  }
}

/** The views of a kill's film, m a css px. */
const CHASE_VIEWS = [0.3, 0.05];
/** The gears a scene's pace is read at (`--gears`): real time and fast. */
const CHASE_GEARS = [0, 1];

/** `chase OUT [--views 0.3,0.05] [--gears 0,1]`: on the hunters world, a kill played as a scene on the real clock (web/src/walk/walk-chases.ts) and filmed from the hunter's stalk to its
 * meal at 0.3 and 0.05 m/px (chase.mjs): `OUT/chase_<mpp>.gif`, `OUT/chase_<mpp>.png`, the frames, and `OUT/chase.json` (how long each part lasts, the
 * fastest body of the scene against its slot's gait). */
async function chaseCmd(out) {
  const t0 = Date.now(), world = SCENES.worlds.hunters, at = worlds('hunters', world, dates(world))[world.at], s = await start();
  await chase(s, at, { px, scale, out, say, views: flags.views ? flags.views.split(',').map(Number) : CHASE_VIEWS, gears: flags.gears ? flags.gears.split(',').map(Number) : CHASE_GEARS });
  await s.stop();
  say(`chase: ${secs(t0)}; ${out}`);
}

/** `flood OUT [--scenes flood] [--only A,B] [--views M,M] [--frames 22]`: the page's god tools of water played on the set's world and filmed (film.mjs). */
async function flood(out) {
  flags.scenes ??= 'flood';
  const { name, set, world, scenes } = setOf(), at = worlds(set.world, world, dates(world))[world.at], s = await start();
  await film(out, { set, name, scenes, flags, s, px, scale, say, at });
  await s.stop();
}


/** `bodies OUT [--only meteor,fire,flood]`: the dead bodies of the takers that god tools kill, on the hunters world (bodies.mjs). */
async function bodiesCmd(out) {
  const t0 = Date.now(), world = SCENES.worlds.hunters, at = worlds('hunters', world, dates(world))[world.at], s = await start();
  await bodies(s, at, { px, scale, out, say, ...(flags.only ? { names: flags.only.split(',') } : {}) });
  await s.stop();
  say(`bodies: ${secs(t0)}; ${out}`);
}


/** `bench SCENE.json OUT [--phone yes] [--watch yes]`: the live layer's programs over a still background, no world (bench.mjs). */
const benchCmd = (scene, out) => bench(scene, out, flags, say);

/** `play OUT [--scenes herds] [--gear 1] [--warm 12] [--frames 12] [--dt 0.5] [--ground yes]`: the animals at a faster gear, filmed as the page plays them (play.mjs). */
async function playCmd(out) {
  flags.scenes ??= 'herds';
  const { set, world, scenes } = setOf();
  await play(out, { set, world, scenes, flags, px, scale, say });
}

/** `ground OUT [--scenes NAME] [--only A,B] [--views M,M] [--programs land,cover] [--against DIR] [--watch yes]`: the set's places drawn by the page with only the ground's program made (ground.mjs). */
const groundCmd = out => ground(out, { ...setOf(), flags: { ...flags, ...(flags.against ? { against: resolve(process.env.INIT_CWD ?? process.cwd(), flags.against) } : {}) }, px, scale, say });

/** `hits OUT [--world FILE] [--speed MS_PER_MP] [--only stomp,flick,season,shower]`: the god tools' blows played on a pretend phone and counted (hits.mjs). */
async function hitsCmd(out) {
  flags.scenes ??= 'owner';
  await hits(out, { ...setOf(), flags, say });
}

/** `gesture OUT [--scripts fling,pinch,rotation,world] [--at X,Y] [--wait MS] [--phone yes]`: the scripted gestures played on the owner's world, the screen checked for plates and for the sea (gesture.mjs). */
async function gestureCmd(out) {
  flags.scenes ??= 'owner';
  const { set, world, scenes } = setOf(), at = worlds(set.world, world, dates(world))[world.at], s = await start();
  const pass = await gesture(out, { at, place: (scenes.find(c => c.name === 'edge') ?? scenes[0]).at, flags, say, s });
  await s.stop();
  if (!pass) process.exitCode = 1;
}

/** `half OUT [--views 0.98,0.24,0.02] [--at X,Y] [--wait MS] [--phone yes]`: the screen half sharp and half soft, pictures to look at for square edges (half.mjs). */
async function halfCmd(out) {
  flags.scenes ??= 'owner';
  const { set, world, scenes } = setOf(), at = worlds(set.world, world, dates(world))[world.at], s = await start();
  await half(out, { at, place: (scenes.find(c => c.name === 'edge') ?? scenes[0]).at, flags, say, s });
  await s.stop();
}

/** `month OUT [--scenes owner] [--only A,B] [--views M,M] [--share 0.5]`: the set's world with a month played and its fade held at a share: the screen is the blend of the two months (month.mjs). */
async function monthCmd(out) {
  flags.scenes ??= 'owner';
  const { set, world, scenes } = setOf(), at = worlds(set.world, world, dates(world))[world.at], s = await start();
  const pass = await month(out, { at, scenes, views: scene => (flags.views ? flags.views.split(',').map(Number) : scene.views ?? set.views), flags, say, s });
  await s.stop();
  if (!pass) process.exitCode = 1;
}

/** `ladder OUT [--scenes zoom] [--only A,B] [--from 4,1,0.3] [--crowns no]`: the same ground at five neighbouring pixel sizes, each beside the mean of the next finer (ladder.mjs). */
async function ladderCmd(out) {
  flags.scenes ??= 'zoom';
  const { set, world, scenes } = setOf(), at = worlds(set.world, world, dates(world))[world.at], s = await start(flags.crowns === 'no' ? {} : { 'site-mask': maskShaders() });
  const ok = await ladder(out, { set, world, scenes, flags, s, at, say });
  await s.stop();
  if (!ok) process.exitCode = 1;
}

/** `trees OUT [--scenes owner] [--only edge] [--views 0.3,0.1]`: the trees the page says stand in shapes over a forest, as dots over the map's picture (trees.mjs). */
async function treesCmd(out) {
  flags.scenes ??= 'owner';
  flags.only ??= 'edge';
  const { world, scenes, set } = setOf(), at = worlds(set.world, world, dates(world))[world.at], s = await start();
  await trees(out, { world, scenes, flags, px, s, at, say });
  await s.stop();
}

/** `season OUT`: the card's trees through the seasons and the blend from month to month (season.mjs); the pictures are small (`--px` 160 by default). */
const seasonCmd = out => season(out, { ...setOf(flags.scenes ?? SEASON_SET), flags, px: +(flags.px ?? SEASON_PX), scale, say });

const tourCmd = out => tour(out, setOf());

async function godCmd(out) {
  flags.scenes ??= 'herds';
  const { set, world, scenes } = setOf();
  await godPlay(out, { set, world, scenes, px, say });
}

const COMMANDS = { hits: hitsCmd, god: godCmd, tour: tourCmd, trees: treesCmd, season: seasonCmd, gesture: gestureCmd, half: halfCmd, month: monthCmd, ladder: ladderCmd, bench: benchCmd, play: playCmd, ground: groundCmd, diff: (a, b) => diff(a, b, say), flood, chase: chaseCmd, bodies: bodiesCmd, set, compare, shot, sheet: sheetCmd, years, cost, between, times: out => times(out), anim };
if (!COMMANDS[cmd]) { say('usage: npm run look -- hits|tour|trees|season|gesture|half|month|ladder|bench|play|god|ground|diff|set|compare|shot|sheet|years|cost|between|times|anim|chase|bodies|flood ... (web/look/README.md)'); process.exit(2); }
// (npm runs the tool in web/: paths are read from where the command was typed, `INIT_CWD`.)
const here = process.env.INIT_CWD ?? process.cwd();
await COMMANDS[cmd](...words.map((w, i) => (cmd === 'sheet' && i === 1 ? w : resolve(here, w))));
