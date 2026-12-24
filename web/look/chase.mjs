// A kill played on the real clock, filmed (look.mjs `chase`): on the hunters world the page plays months until a kill is made a scene
// (web/src/walk/walk-chases.ts), and the scene is looked at from the hunter's stalk to the meal at two views. The page's clock is held at
// each moment of the film (`between.hold`), so a picture is the same every time and the chase, which lasts seconds, is filmed in
// steps of a fraction of a second. The film is a list of moments (`moments`), the camera in the middle of the hunter and the prey.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as P from './page.mjs';
import { sheet } from './lab.mjs';
import { encode } from './encode.mjs';
import { CLOCK } from './clock.mjs';

/** The middle of the hunters world (squares), the view a scene is looked for in (m a css px: it holds the prey's group), the months
 * played at most to find a scene. */
const MIDDLE = 16, FIND_MPP = 0.5, MONTHS_MOST = 36;
/** A scene is filmed only where the crowns close at most this share of the ground at the prey and at the hunter's charge: the plants' cover hides a
 * small body (the live layer is occluded by the slow layer's trees), and a chase must be seen. */
const OPEN_CANOPY = 0.5;
/** The real time the page's clock is held at while a scene is looked for, s (not a census's: a group shows from the time it is first drawn). */
const FIND_S = 100.3;
/** The seconds the film shows before the charge (a hunter stalking), its steps there, and after the prey's fall, its meal's steps and
 * the part of the meal and of the walk back it shows. */
const STALK = { before: 60, step: 6 }, CHASE = { before: 2, after: 2, step: 0.4 }, MEAL = { last: 60, step: 12 }, BACK = { last: 45, step: 15 };
/** The seconds a frame of the film is shown for. */
const FRAME_S = 0.25;
/** The seconds before the charge the clock is put back to when a scene is played to read its pace, the seconds after the prey's fall it is
 * watched to, the ms between looks, and the share its played speed may differ from the gait's. */
const PACE_BEFORE_S = 3, PACE_AFTER_S = 3, PACE_LOOK_MS = 200, PACE_TOLERANCE = 0.01;
/** The metres a pixel at the pace's view: the camera stays on the hunter as the live layer plays it. */
const PACE_MPP = 0.05;
/** The views at most this many m a px are filmed again with the plants' drawing off. */
const BARE_MPP = 0.1;
/** The camera follows the middle of the hunter and the prey while they are within this share of the view's width, else the hunter. */
const FRAMED = 0.7;

/** The tracks the page's scenes hold, as plain numbers: each body's place name, its slot's kind row, its legs ([t0, t1, x, y, vx, vy,
 * pose]), whether it is a prey (`early`), the square it stands in, and the walking speed and top sprint of its slot. */
const tracksOf = page => page.evaluate(() => {
  const e = window.__ew, c = e.walkSource, t = e.between.now().ms / 1000, table = c.walk(t);
  // (The ways home are laid here at once, so a track is whole and has its end.)
  while (e.chases.homes.length) e.chases.serve({ open: () => true, charge: work => work() }, e.chases.homes[0].dueS);
  return [...e.chases.tracks.values()].map(tr => {
    const slot = table.cells.square(tr.group.square).find(s => s.row === tr.group.slot);
    return { place: tr.place, square: tr.group.square, row: tr.group.slot, rank: tr.rank, prey: tr.early, from: tr.from, end: tr.end, walkMs: slot?.walkMs ?? 0, sprintMs: slot?.sprintMs ?? 0, lengthM: tr.lengthM, legs: tr.legs.map(l => [l.t0, l.t1, l.p0[0], l.p0[1], l.v[0], l.v[1], l.pose, l.alpha]) };
  });
});

/** The place of a body of `tr` at real time `t` (the leg that holds it, else the ends). */
const placeAt = (tr, t) => {
  const l = tr.legs.find(q => t >= q[0] && t < q[1]) ?? (t < tr.legs[0][0] ? tr.legs[0] : tr.legs[tr.legs.length - 1]), s = Math.min(Math.max(t, l[0]), l[1]) - l[0];
  return [l[2] + l[4] * s, l[3] + l[5] * s];
};

/** The moments of the film of a scene whose hunter `h` charges at `chargeS` and whose prey falls at `fallS`, and what each shows. */
function moments(h, chargeS, fallS) {
  const out = [], run = (a, b, step, label) => { for (let t = a; t <= b + 1e-9; t += step) out.push({ t: +t.toFixed(3), label: `${label} ${(t - chargeS).toFixed(1)} s` }); };
  run(chargeS - STALK.before, chargeS - CHASE.before - 1e-6, STALK.step, 'stalk');
  run(chargeS - CHASE.before, fallS + CHASE.after, CHASE.step, 'chase');
  run(fallS + CHASE.after + MEAL.step, fallS + MEAL.last, MEAL.step, 'meal');
  run(h.end - BACK.last, h.end - 1, BACK.step, 'back');
  return out;
}

/** The mean share of the ground the crowns close (the walk's `canopyAt`) at the places `spots` (m). */
const canopyOf = (page, spots) => page.evaluate(spots => { const e = window.__ew, nav = e.walkSource.nav(e.walkSource.landOf()); return spots.map(([x, y]) => nav.canopyAt(x, y)); }, spots);

/** Play months until the page holds a scene (a kill whose hunter reaches its charge place within `STALK_MOST_S`) on open ground (`OPEN_CANOPY`),
 * looking at each kill's prey of the month in a wide view; the tracks of the scene whose prey is the biggest of the month's (the biggest body is the
 * one a person sees). The scenes of a month without one are forgotten. */
async function findScene(page, say) {
  for (let m = 0; m < MONTHS_MOST; m++) {
    await page.evaluate(() => { const c = window.__ew.chases; c.tracks.clear(); c.scenes.length = 0; c.homes.length = 0; c.tried.clear(); });
    await P.between(page, 1);
    await P.look(page, { x: MIDDLE, y: MIDDLE, mpp: FIND_MPP, share: 1, real: FIND_S });
    const kills = await page.evaluate(() => {
      const e = window.__ew, table = e.walkSource.walk(e.between.now().ms / 1000);
      // (The kills of the whole map's cells: the walk itself takes up only those of the groups in view.)
      const all = table?.cells.readings.now.takers.cells.flatMap(c => table.cells.cell(c.cell).kills);
      return all ? all.map(k => ({ sx: k.sx, sy: k.sy, row: k.preyRow, rank: k.preyRank })) : [];
    });
    for (const k of kills) {
      // (The ground of a square is read when it is looked at; a square's groups stand only then.)
      await P.look(page, { x: k.sx + 0.5, y: k.sy + 0.5, mpp: FIND_MPP, share: 1, real: FIND_S });
      await P.settle(page);
      const at = await page.evaluate(k => {
        const e = window.__ew, t = e.between.now().ms / 1000, table = e.walkSource.walk(t);
        const slot = table.cells.square(k.sy * table.w + k.sx).find(s => s.row === k.row), prey = slot && table.groupOfRank(slot, k.rank);
        return prey ? prey.keyOf(k.rank, t).p0.map(v => v / table.cellM) : null;
      }, k);
      if (!at) continue;
      await P.look(page, { x: at[0], y: at[1], mpp: FIND_MPP, share: 1, real: FIND_S });
      await P.settle(page);
    }
    const tracks = await tracksOf(page), open = [];
    for (const prey of tracks.filter(tr => tr.prey)) {
      const scene = tracks.filter(tr => tr.square === prey.square), charge = scene.find(tr => !tr.prey && tr.legs.some(l => l[6] === 3))?.legs.find(l => l[6] === 3);
      if (!charge) continue;
      const [atPrey, atHunter] = await canopyOf(page, [[prey.legs[0][2], prey.legs[0][3]], [charge[2], charge[3]]]);
      say(`month ${m + 1}: a scene of a prey ${prey.lengthM.toFixed(2)} m long, canopy ${atPrey.toFixed(2)} at the prey, ${atHunter.toFixed(2)} at the charge`);
      if (atPrey <= OPEN_CANOPY && atHunter <= OPEN_CANOPY) open.push({ prey, scene });
    }
    if (open.length) return open.reduce((a, b) => (b.prey.lengthM > a.prey.lengthM ? b : a)).scene;
  }
  throw new Error(`no kill became a scene on open ground in ${MONTHS_MOST} months`);
}

/** The scene played with the world running at each of the gears `gears` (0 real time, 1 fast): the page's clock is put `PACE_BEFORE_S` before the charge and let
 * run, the world is let go and plays, and the camera stays on the hunter `hunter` at `PACE_MPP` m a pixel, so the live layer draws the scene. Every `PACE_LOOK_MS`
 * the key the live layer holds for the hunter's own row (the texels the card plays: speed, pose, the stretch it holds) is read. Returns, for each
 * gear, the months a second the world really ran at, the least and most speed played in the pose Run (m/s), how many looks saw it, how many of
 * those stretches are no leg of the plan, the seconds the plan's charge lasts, and whether the played speed is the gait's within `PACE_TOLERANCE`. */
async function pace(page, gears, hunter, chargeS, fallS, say) {
  const out = [], cell = await page.evaluate(() => window.__ew.world.meta.cell_m), chargeLegsS = hunter.legs.filter(l => l[6] === 3).reduce((sum, l) => sum + l[1] - l[0], 0);
  for (const gear of gears) {
    await page.evaluate(({ ms, gear }) => { const e = window.__ew; window.__clock.hold(ms); e.between.hold(null); e.setGear(gear); e.hold(false); window.__clock.run(); }, { ms: 1000 * (chargeS - PACE_BEFORE_S), gear });
    const start = await page.evaluate(() => ({ year: window.__ew.world.meta.frames[0].year, ms: performance.now() }));
    const run = { looks: 0, least: Infinity, most: 0, unplanned: 0 };
    let last = start;
    for (;;) {
      const r = await page.evaluate(({ place, cell, mpp }) => {
        const e = window.__ew, t = performance.now() / 1000, tr = e.chases.tracks.get(place), layer = e.sprites;
        if (!tr) return { t, year: e.world.meta.frames[0].year, ms: performance.now() };
        // The camera stays on the hunter (the scene's bodies are drawn wherever they stand, but the view must hold the scene's squares).
        const leg = tr.legs.find(l => t >= l.t0 && t < l.t1) ?? tr.legs[tr.legs.length - 1], s = Math.min(Math.max(t, leg.t0), leg.t1) - leg.t0;
        const x = (leg.p0[0] + leg.v[0] * s) / cell, y = (leg.p0[1] + leg.v[1] * s) / cell, cv = document.getElementById('cv'), m = e.map, sq = cell / mpp;
        m.st.cam = { s: sq, ox: cv.clientWidth / 2 - x * sq, oy: cv.clientHeight / 2 - y * sq }; m.st.fitted = false; m.invalidate();
        // The scene's body is an entity of the chase source (the layer's second) whose id is its place in the scenes' tracks (source-chase.ts); its key is the row the card plays (sprite-keys.ts).
        const id = [...e.chases.tracks.keys()].indexOf(place), slot = layer.rows?.slots.get(id * layer.sources.length + layer.sources.findIndex(x => x.constructor.name === 'ChaseSource'));
        if (slot === undefined) return { t, year: e.world.meta.frames[0].year, ms: performance.now() };
        const d = layer.rows.row(slot), now = e.liveTime.liveS(performance.now()), real = w => t + e.liveTime.liveDiff(w, now);
        const texels = { vx: d[4], vy: d[5], t0: real(d[6]), t1: real(d[7]), pose: Math.round(d[13]) % e.layout.CAUSE_CODE };
        // (Whether the stretch the card plays lies in one of the scene's own legs of the gallop.)
        texels.planned = tr.legs.some(l => l.pose === 3 && texels.t0 >= l.t0 - 0.01 && texels.t1 <= l.t1 + 0.01);
        return { t, year: e.world.meta.frames[0].year, ms: performance.now(), played: texels };
      }, { place: hunter.place, cell, mpp: PACE_MPP });
      last = r;
      if (r.played?.pose === 3) {
        const v = Math.hypot(r.played.vx, r.played.vy);
        run.looks++; run.least = Math.min(run.least, v); run.most = Math.max(run.most, v);
        if (!r.played.planned) run.unplanned++;
      }
      if (r.t > fallS + PACE_AFTER_S) break;
      await new Promise(done => setTimeout(done, PACE_LOOK_MS));
    }
    await page.evaluate(() => { const e = window.__ew; e.hold(true); e.setGear(0); });
    const row = {
      gear, ran: +(12 * (last.year - start.year) / ((last.ms - start.ms) / 1000)).toFixed(2), looks: run.looks,
      playedLeast: +run.least.toFixed(3), playedMost: +run.most.toFixed(3), sprintMs: +hunter.sprintMs.toFixed(3),
      unplanned: run.unplanned, chargeS: +chargeLegsS.toFixed(2),
      pass: run.looks > 0 && run.unplanned === 0 && run.least >= hunter.sprintMs * (1 - PACE_TOLERANCE) && run.most <= hunter.sprintMs * (1 + PACE_TOLERANCE),
    };
    say(`gear ${gear} (ran ${row.ran}): the live layer played the hunter at ${row.playedLeast} to ${row.playedMost} m/s in ${row.looks} looks (sprint ${row.sprintMs}); ${row.unplanned} of them not a leg of the scene's plan, whose charge lasts ${row.chargeS} s: ${row.pass ? 'pass' : 'FAIL'}`);
    out.push(row);
  }
  return out;
}

/** `chase OUT [--frames N]`: the film of one scene at 0.3 and 0.05 m a css px (`views`), its frames (`OUT/frames/`), the animations
 * `OUT/chase_<mpp>.gif`, a contact sheet `OUT/chase_<mpp>.png` and the numbers `OUT/chase.json` (the fastest body of the scene against its
 * slot's gait, how long each part lasts, and the scene's fastest body at each gear of `gears`). */
export async function chase(s, at, { px, scale, out, say, views, gears }) {
  mkdirSync(join(out, 'frames'), { recursive: true });
  const page = await P.open(s.browser, s.url, 'site', at, { px, scale, init: CLOCK });
  await page.evaluate(() => { window.__ew.herdSet.badges = false; });
  const tracks = await findScene(page, say), prey = tracks.find(tr => tr.prey), hunters = tracks.filter(tr => !tr.prey && tr.legs.some(l => l[6] === 3 && tr.row !== prey.row));
  const h = hunters[0], run = h.legs.find(l => l[6] === 3), dead = prey.legs.find(l => l[6] === 5), meal = h.legs.find(l => l[6] === 1);
  const chargeS = run[0], fallS = dead[0], numbers = {
    bodies: tracks.length, hunters: hunters.length, stalkS: +(chargeS - h.from).toFixed(1), chaseS: +(fallS - chargeS).toFixed(2), mealS: +(meal[1] - meal[0]).toFixed(1), backS: +(h.end - meal[1]).toFixed(1),
    gait: tracks.map(tr => ({ place: tr.place, role: tr.prey ? 'prey' : tr.row === prey.row ? 'flees' : 'hunter', walkMs: +tr.walkMs.toFixed(3), sprintMs: +tr.sprintMs.toFixed(3), fastest: +Math.max(0, ...tr.legs.map(l => Math.hypot(l[4], l[5]))).toFixed(3) })),
  };
  say(`scene: stalk ${numbers.stalkS} s, chase ${numbers.chaseS} s, meal ${numbers.mealS} s, walk back ${numbers.backS} s; ${tracks.length} bodies`);
  say(numbers.gait.map(g => `${g.place} ${g.role}: fastest ${g.fastest} m/s, sprint ${g.sprintMs}, walk ${g.walkMs}`).join('\n'));
  const cell = await page.evaluate(() => window.__ew.world.meta.cell_m), list = moments(h, chargeS, fallS), width = await page.evaluate(() => document.getElementById('cv').clientWidth);
  // Each view is filmed as the page draws it, and the closest again with the plants' drawing off (`bare`): the plants hide a small body, and the bare
  // film shows where the bodies go.
  const passes = [...views.map(mpp => ({ mpp, name: `${mpp}` })), ...views.filter(mpp => mpp <= BARE_MPP).map(mpp => ({ mpp, name: `${mpp}_bare`, bare: true }))];
  for (const { mpp, name, bare } of passes) {
    if (bare) await page.evaluate(() => { window.__ew.vegetation.draw = () => {}; });
    const shots = [];
    for (const [k, m] of list.entries()) {
      const a = placeAt(h, m.t), b = placeAt(prey, m.t), near = Math.hypot(a[0] - b[0], a[1] - b[1]) < FRAMED * width * mpp, c = near ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] : a;
      await P.look(page, { x: c[0] / cell, y: c[1] / cell, mpp, share: 1, real: m.t });
      const file = join(out, 'frames', `chase_${name}_${String(k).padStart(2, '0')}.png`), { png } = await P.shot(page, file);
      shots.push({ label: `${m.label}, ${name} m/px`, png, file });
      say(`${name} m/px: ${m.label} (${k + 1}/${list.length})`);
    }
    encode(shots.map(f => ({ file: f.file, dt: FRAME_S })), join(out, `chase_${name}`));
    writeFileSync(join(out, `chase_${name}.png`), await sheet(s.lab, shots, 6));
    say(`${join(out, `chase_${name}.gif`)}`);
  }
  if (gears.length) numbers.pace = await pace(page, gears, h, chargeS, fallS, say);
  numbers.errors = page.errors;
  writeFileSync(join(out, 'chase.json'), JSON.stringify(numbers, null, 1));
  return numbers;
}
