// The dead bodies of the takers that god tools kill (web/src/source-slain.ts): strokes of the page's own god tools on the `hunters` world (a meteor shower
// on land, the Fire tool, a meteor shower over woodland), each on a page of its own; views centred on a body at 1, 0.3, 0.1, 0.05 and 0.02 m/px; a gif
// of a body fading; a body half under a crown; one contact sheet; and the ms a frame takes with and without the bodies.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import * as P from './page.mjs';
import { sheet } from './lab.mjs';

/** The views' scales, m a css pixel. */
export const VIEWS = [1, 0.3, 0.1, 0.05, 0.02];
/** The far view a page is warmed at before a close one (a close view of a cold page times out), m a css pixel. */
const WARM_MPP = 4;
/** The animals whose herds the strokes aim at are longer than this, m (the smaller ones lie too small to see). */
const BIG_M = 1.2;
/** The strokes: the tool's label, the brush's radius (m), the time it is held (ms) and where it is aimed (squares; the densest herd of big animals
 * by default); `forest` is a meteor shower over woodland with big animals, for a body under the crowns. */
const STROKES = {
  meteor: { tool: 'Meteor shower', radius: 600, hold: 6000 },
  fire: { tool: 'Fire', radius: 600, hold: 8000 },
  forest: { tool: 'Meteor shower', radius: 600, hold: 6000, at: [16.1, 21.3] },
};
/** The frames of the cost's median, the seconds each frame of a gif shows. */
const COST_FRAMES = 5, FRAME_S = 0.4;
/** The days of a body's decay the fade gif runs through: whole at 6, gone at 28 (lib/body_marks.wgsl). */
const FADE_DAYS = [0, 6, 10, 14, 18, 22, 25, 27.5];
/** The bodies tried for one under a crown. */
const CROWN_TRIES = 8;
/** A body is half under a crown when its pixels are this share of those a bare one of its length shows (least, most), and it shows this many at least. */
const CROWN_SHARE = [0.2, 0.6], CROWN_PX_LEAST = 40;
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** The square ([x, y], in squares) of the page's world that holds most members of animals longer than `BIG_M` (the slot table of the last frame). */
function densest(page) {
  return page.evaluate(big => {
    const c = window.__ew.walkSource, t = c.walk(window.__ew.between.live().ms / 1000).table, m = c.meta();
    const best = { n: 0, at: [0, 0] }, sum = new Map();
    for (const s of t.slots) if (s.adultM >= big) sum.set(s.sy * m.w + s.sx, (sum.get(s.sy * m.w + s.sx) ?? 0) + s.is);
    for (const [k, n] of sum) if (n > best.n) { best.n = n; best.at = [k % m.w + 0.5, Math.floor(k / m.w) + 0.5]; }
    return best;
  }, BIG_M);
}

/** The bodies the page holds, where each lies now (`laid`): the place in squares, the length (m), and the kind. */
const held = page => page.evaluate(() => window.__ew.slainSource.bodies().map((b, i) => { const at = window.__ew.laid(b, window.__ew.scene.ms()); return { i, x: at.x / 2000, y: at.y / 2000, len: b.len, cause: b.cause, ent: b.ent }; }));

/** The time a burnt body's clock is moved on for the stills, ms (its embers are out by then: lib/body_marks.wgsl `EMBER_S`). */
const EMBERS_OUT_MS = 200000;

/** Stroke `s` on `page`, and the bodies it leaves (waited for), the longest first. */
async function stroke(page, s) {
  const at = s.at ?? (await densest(page)).at, view = s.view ?? at;
  await page.evaluate(() => { window.__ew.herdSet.badges = false; });
  await P.look(page, { x: view[0], y: view[1], mpp: s.mpp ?? WARM_MPP });
  await P.shot(page);
  await page.evaluate(({ s, at }) => { const e = window.__ew, g = e.god, tool = e.godTool(s.tool); if (!tool) throw new Error(`no tool ${s.tool}`); e.setGod(true); g.pick(tool); g.radius = s.radius; g.start(at[0], at[1]); }, { s, at });
  await sleep(s.hold);
  if (s.rain) { await page.evaluate(({ s, at }) => window.__ew.live.brush(window.__ew.godTool('Flood').code, [[at[0], at[1], s.rain]], s.radius, -1), { s, at }); await sleep(s.hold); }
  await page.evaluate(() => window.__ew.god.end());
  let list = [];
  for (let k = 0; k < 90 && !list.length; k++) { await sleep(1000); list = await held(page); }
  await sleep(5000);
  // (A picture takes minutes in software GL: the embers of a burnt body are out for the stills.)
  await page.evaluate(out => { window.__ew.setGod(false); window.__ew.slainSource.bodies().forEach(b => { if (b.cause === 'flame') b.born -= out; }); window.__ew.map.invalidate(); }, EMBERS_OUT_MS);
  return (await held(page)).sort((a, b) => b.len - a.len);
}

/** The picture of body `b` at `mpp`, after a warm far view over it. */
async function seen(page, b, mpp, file = null) {
  await P.look(page, { x: b.x, y: b.y, mpp: Math.max(mpp, WARM_MPP) });
  await P.shot(page);
  await P.look(page, { x: b.x, y: b.y, mpp });
  return P.shot(page, file);
}

/** The same view with the bodies left out. */
async function bare(page, b, mpp, file = null) {
  await page.evaluate(() => { const bd = window.__ew.slainSource; window.__kept = bd.kept; bd.kept = []; window.__ew.map.invalidate(); });
  await sleep(2500);
  const png = (await seen(page, b, mpp, file)).png;
  await page.evaluate(() => { window.__ew.slainSource.kept = window.__kept; window.__ew.map.invalidate(); });
  await sleep(2500);
  return png;
}

/** How many pixels differ between the pictures `a` and `b` (PNG bytes), in the lab page. */
const differ = (lab, a, b) => lab.evaluate(async ({ a, b }) => {
  const load = async s => { const i = new Image(); i.src = `data:image/png;base64,${s}`; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height).data; };
  const A = await load(a), B = await load(b); let n = 0;
  for (let k = 0; k < A.length; k += 4) if (Math.abs(A[k] - B[k]) + Math.abs(A[k + 1] - B[k + 1]) + Math.abs(A[k + 2] - B[k + 2]) > 30) n++;
  return n;
}, { a: a.toString('base64'), b: b.toString('base64') });

/** A gif of `frames` (files) at `file`. */
function gif(frames, list, file) {
  writeFileSync(list, frames.map(f => `file '${f}'\nduration ${FRAME_S}`).join('\n') + `\nfile '${frames[frames.length - 1]}'\n`);
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-vf', 'split[a][b];[a]palettegen[p];[b][p]paletteuse', '-loop', '0', file]);
}

/** The ms a frame takes (the median of `COST_FRAMES`) in the page's view, with the bodies and with them left out. */
async function cost(page) {
  const median = () => page.evaluate(async N => {
    const e = window.__ew, t = [];
    for (let i = 0; i < N; i++) { e.map.invalidate(); const a = performance.now(); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); t.push(performance.now() - a); }
    return t.sort((a, b) => a - b)[N >> 1];
  }, COST_FRAMES);
  const withBodies = await median();
  await page.evaluate(() => { const b = window.__ew.slainSource; window.__kept = b.kept; b.kept = []; });
  const without = await median();
  await page.evaluate(() => { window.__ew.slainSource.kept = window.__kept; });
  return { with: withBodies, without };
}


/** The strokes `names` on the world at `at`: pictures under `out`; lines to `say`. `s` is the tool's server and browser (look.mjs `start`). */
export async function bodies(s, at, { px, scale, out, say, names = Object.keys(STROKES).filter(n => n !== 'forest') }) {
  mkdirSync(join(out, 'frames'), { recursive: true });
  const items = [], result = {}, errors = [];
  for (const name of names) {
    const page = await P.open(s.browser, s.url, 'site', at, { px, scale });
    page.on('crash', () => say(`the page crashed in ${name}`));
    const cellM = await page.evaluate(() => window.__ew.world.meta.cell_m);
    await P.look(page, { x: 16, y: 16, mpp: 60 });
    await P.shot(page);
    const list = await stroke(page, STROKES[name]);
    const causes = list.reduce((m, b) => (m[b.cause] = (m[b.cause] ?? 0) + 1, m), {});
    say(`${name}: ${list.length} bodies ${JSON.stringify(causes)}; longest ${list[0]?.len.toFixed(2)} m`);
    result[name] = { causes, bodies: list.slice(0, 12) };
    if (!list.length) { errors.push(...page.errors); await page.close(); continue; }
    const b = list[0];
    if (name === 'forest') {
      // A body half under a crown: of the bodies, the one whose pixels are a fitting share of a bare body's (the same view with and without the bodies).
      let best = null;
      for (const c of list.filter(x => x.len >= BIG_M).slice(0, CROWN_TRIES)) {
        const [a, bareView] = [(await seen(page, c, 0.05)).png, await bare(page, c, 0.05)], n = await differ(s.lab, a, bareView);
        const share = n / (0.25 * (c.len / 0.05) ** 2);
        say(`  body ${c.i} (${c.len.toFixed(1)} m): ${n} px, ${share.toFixed(2)} of a bare body`);
        if (n >= CROWN_PX_LEAST && (!best || Math.abs(share - (CROWN_SHARE[0] + CROWN_SHARE[1]) / 2) < Math.abs(best.share - (CROWN_SHARE[0] + CROWN_SHARE[1]) / 2))) best = { c, share, png: a };
      }
      if (best) { writeFileSync(join(out, 'under_crown_0.05.png'), best.png); items.push({ label: `under a crown, 0.05 m/px (${best.share.toFixed(2)} of a bare body)`, png: best.png }); result.forest.chosen = best.c; }
      errors.push(...page.errors);
      await page.close();
      continue;
    }
    for (const mpp of VIEWS) {
      const { png } = await seen(page, b, mpp, join(out, `${name}_${mpp}.png`));
      items.push({ label: `${name} ${mpp} m/px (${b.len.toFixed(1)} m body)`, png });
      say(`  ${name} ${mpp} m/px`);
    }
    if (name === 'fire') for (const mpp of [0.05, 0.02]) await bare(page, b, mpp, join(out, 'frames', `fire_${mpp}_bare.png`));
    if (name === 'meteor') {
      // Where the broken bodies lie against the strikes: in crater radii (the blanket buries to 2.5, the blast flattens trees to 2.0).
      result.meteor.ring = await page.evaluate(() => { const bd = window.__ew.slainSource; return bd.bodies().filter(x => x.cause === 'broken').slice(0, 30).map(x => { const k = bd.impacts.map(i => Math.hypot(x.x - i.x, x.y - i.y) / i.r); return +Math.min(...k).toFixed(2); }).sort((p, q) => p - q); });
      say(`  broken bodies lie ${result.meteor.ring.slice(0, 8).join(', ')} crater radii from the nearest strike (blanket 2.5, trees flattened to 2.0)`);
      // A body fading: its world clock moved on to each of FADE_DAYS since it died, at 0.02 m/px on one body.
      const frames = [];
      for (const [i, days] of FADE_DAYS.entries()) {
        await page.evaluate(days => { const bd = window.__ew.slainSource; bd.kept.forEach(x => { x.worldS = (x.was ??= x.worldS) - days * 86400; }); }, days);
        const file = join(out, 'frames', `fade_${String(i).padStart(2, '0')}.png`);
        await seen(page, b, 0.02, file);
        frames.push(file);
      }
      await page.evaluate(() => window.__ew.slainSource.kept.forEach(x => { x.worldS = x.was; }));
      gif(frames, join(out, 'frames', 'fade.txt'), join(out, 'fade.gif'));
      say(`${join(out, 'fade.gif')}`);
      await seen(page, b, 0.02);
      const ms = await cost(page);
      say(`ms a frame at 0.02 m/px with ${list.length} bodies held (one in view): ${ms.with.toFixed(0)} with, ${ms.without.toFixed(0)} without (software GL)`);
      result.cost = ms;
    }
    errors.push(...page.errors);
    await page.close();
  }
  writeFileSync(join(out, 'bodies.json'), JSON.stringify(result, null, 1));
  writeFileSync(join(out, 'sheet.png'), await sheet(s.lab, items, 5));
  const other = errors.filter(e => !/has not finished a frame of the map/.test(e));
  say(`${errors.length} page errors, ${other.length} of them other than a software card's slow frames${other.length ? `: ${[...new Set(other)].map(e => e.slice(0, 200)).join(' | ')}` : ''}`);
}
