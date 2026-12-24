// `play OUT`: the animals at a faster gear, filmed as the page plays them. The real page on a small saved world (the set `herds` by
// default) runs at a gear on its own clock, and the map is photographed every `--dt` s: the signs, the lines and what moves along them, as a
// player sees them. By default only the programs of the animals' looks are made (`KEEP`): the page makes each of its programs one after
// the other on one thread, and the ground's alone takes most of a minute here, so the ground is black and the film starts in
// seconds; `--ground yes` draws the whole map.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import * as P from './page.mjs';
import { lab, sheet } from './lab.mjs';
import { encode } from './encode.mjs';
import { worlds, dates } from './worlds.mjs';

/** The programs made where the ground is not drawn: the plates' compose and the animals' looks (bodies, signs, lines). */
const KEEP = ['plates', 'members', 'lying', 'signs', 'lines'];
/** A program the page is not asked to make: it compiles at once and draws nothing. */
const STUB_VERTEX = '#version 300 es\nvoid main() { gl_Position = vec4(0.0); }\n';
const stubFragment = targets => `#version 300 es\nprecision highp float;\n${Array.from({ length: targets }, (_, k) => `layout(location = ${k}) out vec4 o${k};`).join('\n')}\nvoid main() { ${Array.from({ length: targets }, (_, k) => `o${k} = vec4(0.0);`).join(' ')} }\n`;
/** The sheet of a film holds its pictures in this many columns. */
const SHEET_COLS = 6;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const secs = ms => `${(ms / 1000).toFixed(1)} s`;

/** The built page's programs (the JSON text in `web/dist/index.html`) with all but `KEEP` made stubs. */
function stubbed() {
  const html = readFileSync(join(P.ROOT, 'web/dist/index.html'), 'utf8'), i = html.indexOf('const SHADERS = ') + 16, j = html.indexOf(';\n', i);
  const all = JSON.parse(html.slice(i, j));
  for (const [name, p] of Object.entries(all)) if (!KEEP.includes(name)) all[name] = { ...p, vertex: STUB_VERTEX, fragment: stubFragment(p.targets ?? 1) };
  return JSON.stringify(all);
}

/** Put (x, y) squares at the middle of the map of `page`, a css pixel `mpp` metres, the page's clock running. */
const aim = (page, x, y, mpp) => page.evaluate(({ x, y, mpp }) => {
  const e = window.__ew, m = e.map, cv = document.getElementById('cv'), s = e.world.meta.cell_m / mpp;
  e.between.hold(null);
  m.st.cam = { s, ox: cv.clientWidth / 2 - x * s, oy: cv.clientHeight / 2 - y * s }; m.st.fitted = false; m.invalidate();
}, { x, y, mpp });

/** What the page shows of the animals now: the world's year, the signs shown and the lines on the list. */
const told = page => page.evaluate(() => {
  const e = window.__ew;
  return { year: +e.world.meta.frames[0].year.toFixed(2), signs: e.signs.list.shown, lines: e.lines.shown.length, looks: e.animalView.at(performance.now() / 1000) };
});

/** `play OUT [--scenes herds] [--only A,B] [--views M,M] [--gear 1] [--warm 3] [--frames 12] [--dt 0.5] [--ground yes]` on the set `set` of
 * the world `world` (look.mjs `setOf`): for each scene and view the page plays at gear `--gear` for `--warm` s, then `--frames` pictures are
 * taken `--dt` s apart: `OUT/<scene>_<mpp>_NN.png`, a sheet `OUT/<scene>_<mpp>.png`, the animation `.gif` and `.webp`, and `OUT/play.json`. */
export async function play(out, { set, world, scenes, flags, px, scale, say }) {
  const t0 = Date.now(), at = worlds(set.world, world, dates(world))[world.at], ground = flags.ground === 'yes';
  const gear = +(flags.gear ?? 1), warm = +(flags.warm ?? 3), frames = +(flags.frames ?? 12), dt = +(flags.dt ?? 0.5);
  mkdirSync(out, { recursive: true });
  P.site('site-play', ground ? null : stubbed());
  const { server, url } = await P.serve(), browser = await P.launch(), labPage = await lab(browser);
  const page = await P.open(browser, url, 'site-play', at, { px, scale, months: 0 });
  say(`page open on ${at} in ${secs(Date.now() - t0)}${ground ? '' : ' (the ground is not drawn)'}`);
  const result = { world: at, gear, dt, films: {} };
  for (const scene of scenes) for (const mpp of flags.views ? flags.views.split(',').map(Number) : scene.views ?? set.views) {
    const name = `${scene.name}_${mpp}`, shots = [];
    await aim(page, scene.at[0], scene.at[1], mpp);
    await page.evaluate(g => { const e = window.__ew; e.setGear(g); e.hold(false); }, gear);
    await sleep(1000 * warm);
    const start = Date.now();
    for (let k = 0; k < frames; k++) {
      await sleep(Math.max(start + 1000 * k * dt - Date.now(), 0));
      const t = (Date.now() - start) / 1000, file = join(out, `${name}_${String(k).padStart(2, '0')}.png`), png = await (await page.$('#map')).screenshot();
      writeFileSync(file, png);
      shots.push({ file, t, png, ...(await told(page)) });
    }
    await page.evaluate(() => window.__ew.hold(true));
    writeFileSync(join(out, `${name}.png`), await sheet(labPage, shots.map(f => ({ label: `${name} t=${f.t.toFixed(1)} s, year ${f.year}`, png: f.png })), SHEET_COLS));
    encode(shots.map((f, k) => ({ file: f.file, dt: (shots[k + 1]?.t ?? f.t + dt) - f.t })), join(out, name));
    result.films[name] = shots.map(({ t, year, signs, lines, looks }) => ({ t: +t.toFixed(2), year, signs, lines, looks }));
    say(`${name}: ${frames} pictures over ${secs(Date.now() - start)}, years ${shots[0].year} to ${shots[shots.length - 1].year}; ${join(out, `${name}.png`)}`);
  }
  result.errors = page.errors;
  writeFileSync(join(out, 'play.json'), JSON.stringify(result, null, 1));
  await browser.close(); server.close();
  say(`play: ${secs(Date.now() - t0)}, ${result.errors.length} page errors; ${out}`);
}
