// The dead bodies of the takers that god tools kill (web/src/bodies.ts): three strokes of the page's own god tools on the `hunters` world (a meteor
// on land, the fire tool, a flood), each on a page of its own; views centred on a body at 1, 0.3, 0.1, 0.05 and 0.02 m/px; two short gifs (drowned
// bodies drifting, a body fading); a body partly behind a tree; one contact sheet; and the ms a frame takes with and without the bodies.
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
/** The strokes: the tool's label, the brush's radius (m), the time it is held (ms); a flood adds `rain` ([depth m]) to the brush and is aimed at
 * `at` (squares) while the camera stands at `view` over the land it floods (a body is made only where the page looks: web/src/bodies.ts). */
const STROKES = {
  meteor: { tool: 'Meteor shower', radius: 600, hold: 6000 },
  fire: { tool: 'Fire', radius: 600, hold: 8000 },
  flood: { tool: 'Flood', radius: 3000, hold: 3000, rain: 3, at: [16.2, 20.0], view: [16, 20], mpp: 30 },
};
/** The frames of the cost's median, the frames of a gif and the seconds each shows. */
const COST_FRAMES = 5, GIF_FRAMES = 8, FRAME_S = 0.4;
/** The days of a body's decay a gif of the fade runs through (lib/body_marks.wgsl: whole at six, gone at 28). */
const FADE_DAYS = [0, 6, 10, 14, 18, 21, 24, 27];
/** The shares of its drift the drift gif runs a body over (from, to): the body moves some tens of metres. */
const DRIFT_SHARES = [0.3, 0.34];
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** The square ([x, y], in squares) of the page's world that holds most members of animals longer than `BIG_M` (the slot table of the last frame). */
function densest(page) {
  return page.evaluate(big => {
    const c = window.__ew.creatures, t = c.slots(), m = c.meta();
    const slots = m.herds.slots, T = t.table, best = { n: 0, at: [0, 0] };
    for (let sy = 0; sy < m.h; sy++) for (let sx = 0; sx < m.w; sx++) {
      let n = 0;
      for (let r = 0; r < slots; r++) { const a = ((sy * slots + r) * m.w + sx) * 5 * 4; if (T[a + 4] >= big) n += T[a + 1]; }
      if (n > best.n) { best.n = n; best.at = [sx + 0.5, sy + 0.5]; }
    }
    return best;
  }, BIG_M);
}

/** The bodies the page holds, where each lies now (`laid`): the place in squares, the length (m), the kind, the drift's end (squares) and its seconds. */
const held = page => page.evaluate(() => window.__ew.bodies.bodies().map((b, i) => { const at = window.__ew.laid(b, performance.now()); return { i, x: at.x / 2000, y: at.y / 2000, len: b.len, cause: b.cause, ent: b.ent, drift: b.drift && { x: b.drift.x / 2000, y: b.drift.y / 2000, s: b.drift.seconds } }; }));

/** The share of its drift a drowned body is held at for the stills (a floating body moves while a picture is made, minutes in software GL). */
const STILL_DRIFT = 0.3;
/** The time a burnt body's clock is moved on for the stills, ms (its embers are out by then: lib/body_marks.wgsl `EMBER_S`). */
const EMBERS_OUT_MS = 200000;

/** Stroke `s` on `page`, and the bodies it leaves (waited for), the longest first. */
async function stroke(page, s, cell_m) {
  const at = s.at ?? (await densest(page)).at, view = s.view ?? at;
  await page.evaluate(() => { window.__ew.herdMarks.badges = false; });
  await P.look(page, { x: view[0], y: view[1], mpp: s.mpp ?? WARM_MPP });
  await P.shot(page);
  await page.evaluate(({ s, at }) => { const e = window.__ew, g = e.god, tool = e.godTool(s.tool); if (!tool) throw new Error(`no tool ${s.tool}`); e.setGod(true); g.pick(tool); g.radius = s.radius; g.start(at[0], at[1]); }, { s, at });
  await sleep(s.hold);
  if (s.rain) { await page.evaluate(({ s, at }) => window.__ew.live.brush(6, [[at[0], at[1], s.rain]], s.radius, -1), { s, at }); await sleep(s.hold); }
  await page.evaluate(() => window.__ew.god.end());
  let list = [];
  for (let k = 0; k < 90 && !list.length; k++) { await sleep(1000); list = await held(page); }
  await sleep(4000);
  // (A picture takes minutes in software GL: the embers of a burnt body are out and a floating body is held where it is for the stills.)
  await page.evaluate(({ share, out }) => { window.__ew.setGod(false); window.__ew.bodies.bodies().forEach(b => { if (b.drift) b.frozen = share; if (b.cause === 'flame') b.born -= out; }); window.__ew.map.invalidate(); }, { share: STILL_DRIFT, out: EMBERS_OUT_MS });
  return { list: (await held(page)).sort((a, b) => b.len - a.len), at, cell_m };
}

/** The picture of body `b` at `mpp`, after a warm far view over it. */
async function seen(page, b, mpp, file = null) {
  await P.look(page, { x: b.x, y: b.y, mpp: Math.max(mpp, WARM_MPP) });
  await P.shot(page);
  await P.look(page, { x: b.x, y: b.y, mpp });
  return P.shot(page, file);
}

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
  await page.evaluate(() => { const b = window.__ew.bodies; window.__kept = b.list; b.list = []; });
  const without = await median();
  await page.evaluate(() => { window.__ew.bodies.list = window.__kept; });
  return { with: withBodies, without };
}

/** The strokes `names` on the world at `at`: pictures under `out`; lines to `say`. `s` is the tool's server and browser (look.mjs `start`). */
export async function bodies(s, at, { px, scale, out, say, names = Object.keys(STROKES), tree = 0 }) {
  mkdirSync(join(out, 'frames'), { recursive: true });
  const items = [], result = {}, errors = [];
  let cell_m = 2000;
  for (const name of names) {
    const page = await P.open(s.browser, s.url, 'site', at, { px, scale });
    page.on('crash', () => say(`the page crashed in ${name}`));
    cell_m = await page.evaluate(() => window.__ew.world.meta.cell_m);
    await P.look(page, { x: 16, y: 16, mpp: 60 });
    await P.shot(page);
    const { list } = await stroke(page, STROKES[name], cell_m);
    const causes = list.reduce((m, b) => (m[b.cause] = (m[b.cause] ?? 0) + 1, m), {});
    say(`${name}: ${list.length} bodies ${JSON.stringify(causes)}; longest ${list[0]?.len.toFixed(2)} m`);
    result[name] = { causes, bodies: list.slice(0, 12) };
    if (!list.length) { errors.push(...page.errors); await page.close(); continue; }
    const b = list[0];
    for (const mpp of VIEWS) {
      const { png } = await seen(page, b, mpp, join(out, `${name}_${mpp}.png`));
      items.push({ label: `${name} ${mpp} m/px (${b.len.toFixed(1)} m body)`, png });
      say(`  ${name} ${mpp} m/px`);
    }
    if (name === 'meteor') {
      // A body partly behind a tree: the bodies in turn at 0.05 m/px; the tool keeps the `--tree`th.
      const near = list.filter(x => x.len >= BIG_M).slice(0, 6);
      const k = Math.min(tree, near.length - 1), { png } = await seen(page, near[k], 0.05, join(out, `behind_tree_${k}.png`));
      items.push({ label: `body ${k} of ${near.length}, 0.05 m/px`, png });
      // A body fading: its world clock moved on to each of FADE_DAYS since it died.
      const frames = [];
      for (const [i, days] of FADE_DAYS.entries()) {
        await page.evaluate(days => { const bd = window.__ew.bodies; bd.list.forEach(x => { x.worldS = (x.was ??= x.worldS) - days * 86400; }); }, days);
        const file = join(out, 'frames', `fade_${String(i).padStart(2, '0')}.png`);
        await seen(page, b, 0.05, file);
        frames.push(file);
      }
      await page.evaluate(() => window.__ew.bodies.list.forEach(x => { x.worldS = x.was; }));
      gif(frames, join(out, 'frames', 'fade.txt'), join(out, 'fade.gif'));
      say(`${join(out, 'fade.gif')}`);
      await seen(page, b, 0.02);
      const ms = await cost(page);
      say(`ms a frame at 0.02 m/px with ${list.length} bodies held (one in view): ${ms.with.toFixed(0)} with, ${ms.without.toFixed(0)} without (software GL)`);
      result.cost = ms;
    }
    if (name === 'flood') {
      // The drowned bodies drifting: the longest drowned body's drift clock set to shares of its seconds, a few shares about the stills' share, so the
      // body moves over a view of 0.1 m/px (a whole drift runs over some hundred metres).
      const d = list[0], frames = [];
      let mid = null;
      for (let i = 0; i < GIF_FRAMES; i++) {
        const share = DRIFT_SHARES[0] + (DRIFT_SHARES[1] - DRIFT_SHARES[0]) * i / (GIF_FRAMES - 1);
        await page.evaluate(({ i, share }) => { const b = window.__ew.bodies.list[i]; if (b.drift) { b.frozen = share; } }, { i: d.i, share });
        const at = await page.evaluate(i => { const a = window.__ew.laid(window.__ew.bodies.list[i], performance.now()); return { x: a.x / 2000, y: a.y / 2000 }; }, d.i);
        if (i === 0) mid = at;
        const file = join(out, 'frames', `drift_${String(i).padStart(2, '0')}.png`);
        await P.look(page, { x: mid.x, y: mid.y, mpp: 0.1 });
        await P.shot(page, file);
        frames.push(file);
      }
      gif(frames, join(out, 'frames', 'drift.txt'), join(out, 'drift.gif'));
      say(`${join(out, 'drift.gif')}`);
    }
    errors.push(...page.errors);
    await page.close();
  }
  writeFileSync(join(out, 'bodies.json'), JSON.stringify(result, null, 1));
  writeFileSync(join(out, 'sheet.png'), await sheet(s.lab, items, 5));
  const other = errors.filter(e => !/has not finished a frame of the map/.test(e));
  say(`${errors.length} page errors, ${other.length} of them other than a software card's slow frames${other.length ? `: ${[...new Set(other)].map(e => e.slice(0, 200)).join(' | ')}` : ''}`);
}
