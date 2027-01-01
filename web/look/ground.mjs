// `ground OUT`: the ground's look in a few seconds. The real page on a saved world draws a scene set's places, but only the programs
// asked for are made (`--programs`, besides `KEEP`): the page makes each of its programs one after the other on one thread, and
// the ground needs the one (426 kB of GLSL). With `--watch yes` the page stays open: a change of a shader builds the programs again
// (web/shade, 0.4 s), swaps the changed one into the page, and the places are drawn again, with the world, the ground's tiles and the
// detail's textures kept (README.md "The ground bench").
import { readFileSync, writeFileSync, mkdirSync, existsSync, watch } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import * as P from './page.mjs';
import { lab, sheet, same } from './lab.mjs';
import { worlds, dates } from './worlds.mjs';
import { ROOT } from './page.mjs';

/** The programs made by default: the map's ground (its variant for dry plates too), with its sea behind it, the plates' compose and the programs that compose reads (the snow's ramp, the fall's noise, cloud lighting, the crowns' plate), and the copy of a plate that is drawn again in part (a scene's marks). */
export const KEEP = ['backdrop', 'plates', 'plate_copy', 'snow_ramp', 'fall_noise', 'cloud_light', 'plate_trees', 'land', 'land_dry'];
/** A program the page is not asked to make: it compiles at once and draws nothing, where it is drawn at all. */
const STUB_VERTEX = '#version 300 es\nvoid main() { gl_Position = vec4(0.0); }\n';
const stubFragment = targets => `#version 300 es\nprecision highp float;\n${Array.from({ length: targets }, (_, k) => `layout(location = ${k}) out vec4 o${k};`).join('\n')}\nvoid main() { ${Array.from({ length: targets }, (_, k) => `o${k} = vec4(0.0);`).join(' ')} }\n`;
/** Mesa's llvmpipe makes the machine code of a program when it first draws it, and the ground's takes 90 s with its optimisation passes
 * and about 35 s without (`GALLIVM_PERF=nopt`); the pictures are a few small frames, so the code's speed hardly shows. */
export const LLVM_PASSES = 'nopt';
/** A change of a file is acted on once it has been still this long, ms. */
const SETTLE_MS = 300;

const secs = ms => `${(ms / 1000).toFixed(1)} s`;

/** The page's programs as web/shade writes them from web/shaders now, with all but those of `keep` made stubs: the JSON text. */
export function programs(keep, file) {
  execFileSync('cargo', ['run', '-q', '--profile', 'fast', '-p', 'ew-shade', '--', 'shaders', file], { cwd: join(ROOT, 'web'), stdio: ['ignore', 'ignore', 'inherit'] });
  return stubbed(JSON.parse(readFileSync(file, 'utf8')), keep);
}

/** The programs `all` with all but those of `keep` made stubs. */
export function stubbed(all, keep) {
  return Object.fromEntries(Object.entries(all).map(([name, p]) => [name, keep.includes(name) ? p : { ...p, vertex: STUB_VERTEX, fragment: stubFragment(p.targets ?? 1) }]));
}

/** In the running page, the programs `changed` (name: program) put in place of those it holds, so the next draw makes them. */
const swap = (page, changed) => page.evaluate(changed => {
  const e = window.__ew, linker = e.map.st.gpu.back.programs;
  for (const [name, p] of Object.entries(changed)) { e.shaders[name] = p; linker.linked.delete(name); linker.built.delete(name); }
  // Plate lookups stay resident across views. The cloud bake reads the noise bake.
  for (const [name, bake] of e.map.st.compose?.baked ?? []) {
    if (changed[name] || (name === 'cloud_light' && changed.fall_noise)) bake.drawn = false;
  }
  e.map.invalidate();
}, changed);

/** Draw each scene of `scenes` at each of its views in `page`; the pictures go to `out`, the contact sheet is made over `labPage`. Where
 * `against` (a folder of the full page's pictures of the same set, `set`) holds a picture of the same name, the two are put side by side
 * (`out/against.png`: ground bench, then page) and the share of pixels that stay is said. */
async function draw(page, labPage, out, { set, scenes, views, against, say }) {
  const items = [], pairs = [], t0 = Date.now();
  // (The nearest view first: on a fresh page a far view first leaves the next one never whole.)
  for (const scene of scenes) for (const mpp of [...(views ?? scene.views ?? set.views)].sort((a, b) => a - b)) {
    const t = Date.now(), file = `${scene.name}_${mpp}.png`;
    // A scene's marks of the small god tools (README.md "The ground bench"), metres from its place, made up for the picture: laid once the ground stands whole, as a blow's are (a month of the world that comes in later would take them away).
    const lay = blows => page.evaluate(({ blows, at }) => { const e = window.__ew, c = e.world.meta.cell_m; e.blowBook.set(blows.map(b => ({ path: b.path.map(([x, y]) => [at[0] + x / c, at[1] + y / c]), widthM: b.width, kind: b.kind, depthM: b.depth, age: b.age ?? 0, seed: b.seed ?? 1 })), c); }, { blows, at: scene.at });
    await lay([]);
    await P.look(page, { x: scene.at[0], y: scene.at[1], mpp, ...scene.clock });
    if (scene.blows) { await P.settle(page); await lay(scene.blows); }
    const { png } = await P.shot(page, join(out, file));
    items.push({ label: `${scene.name} ${mpp} m/px`, png });
    const other = against && join(against, file);
    if (other && existsSync(other)) {
      const whole = readFileSync(other), s = await same(labPage, png, whole);
      pairs.push({ label: `${scene.name} ${mpp}: ground bench`, png }, { label: `page: ${s.stay} % stay, mean difference ${s.mean_diff}`, png: whole });
      say(`  ${scene.name} ${mpp}: ${secs(Date.now() - t)}; against the page: ${s.stay} % of pixels stay, mean difference ${s.mean_diff}`);
    } else say(`  ${scene.name} ${mpp}: ${secs(Date.now() - t)}`);
  }
  writeFileSync(join(out, 'sheet.png'), await sheet(labPage, items, (views ?? set.views).length));
  if (pairs.length) writeFileSync(join(out, 'against.png'), await sheet(labPage, pairs, 4));
  say(`${items.length} pictures in ${secs(Date.now() - t0)}: ${join(out, 'sheet.png')}${page.errors.length ? `; page errors: ${[...new Set(page.errors)].slice(0, 3).join(' | ')}` : ''}`);
}

/** `ground OUT [--scenes NAME] [--only A,B] [--views M,M] [--programs land,cover] [--against DIR] [--watch yes]` on the set `set` (look.mjs `setOf`). */
export async function ground(out, { name, set, world, scenes, flags, px, scale, say }) {
  process.env.GALLIVM_PERF ??= LLVM_PASSES;
  const t0 = Date.now(), keep = [...new Set([...KEEP, ...(flags.programs?.split(',') ?? [])])], file = join(P.OUT, 'ground-shaders.json');
  mkdirSync(out, { recursive: true });
  const at = worlds(set.world, world, dates(world))[world.at];
  let current = programs(keep, file);
  say(`world and programs: ${secs(Date.now() - t0)} (made: ${keep.join(', ')})`);
  P.site('ground', JSON.stringify(current));
  const { server, url } = await P.serve(), browser = await P.launch(), labPage = await lab(browser);
  const page = await P.open(browser, url, 'ground', at, { px, scale, months: world.step ?? 1 }), views = flags.views?.split(',').map(Number);
  say(`page open on the world: ${secs(Date.now() - t0)}`);
  const run = () => draw(page, labPage, out, { set, scenes, views, against: flags.against, say });
  await run();
  say(`first sheet ${secs(Date.now() - t0)} after the command began (set ${name})`);
  if (flags.watch !== 'yes') { await browser.close(); server.close(); return; }
  say('watching web/shaders: a change builds the programs, swaps the changed ones into the page and draws the places again (Ctrl-C ends)');
  let timer = 0, working = Promise.resolve();
  const act = async () => {
    const t1 = Date.now();
    try {
      const next = programs(keep, file), changed = Object.fromEntries(Object.entries(next).filter(([k, p]) => JSON.stringify(p) !== JSON.stringify(current[k])));
      current = next;
      if (!Object.keys(changed).length) return say('no program changed');
      say(`programs built: ${secs(Date.now() - t1)}; changed: ${Object.keys(changed).join(', ')}`);
      await swap(page, changed);
      await run();
      say(`edit to sheet: ${secs(Date.now() - t1)}`);
    } catch (e) { say(`failed: ${e.message.split('\n')[0]}`); }
  };
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => browser.close().finally(() => process.exit(0)));
  watch(join(ROOT, 'web/shaders'), { recursive: true }, () => { clearTimeout(timer); timer = setTimeout(() => { working = working.then(act); }, SETTLE_MS); });
  await new Promise(() => {});
}
