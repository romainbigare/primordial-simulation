// A kill played on the real clock, filmed (look.mjs `chase`): on the hunters world the page plays months until a kill is made a scene
// (web/src/walk-chases.ts), and the scene is looked at from the hunter's stalk to the meal at two views. The page's clock is held at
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
const MIDDLE = 16, FIND_MPP = 0.5, MONTHS_MOST = 8;
/** The real time the page's clock is held at while a scene is looked for, s (not a census's: a group shows from the time it is first drawn). */
const FIND_S = 100.3;
/** The seconds the film shows before the charge (a hunter stalking), its steps there, and after the prey's fall, its meal's steps and
 * the part of the meal and of the walk back it shows. */
const STALK = { before: 60, step: 6 }, CHASE = { before: 2, after: 2, step: 0.4 }, MEAL = { last: 60, step: 12 }, BACK = { last: 45, step: 15 };
/** The seconds a frame of the film is shown for. */
const FRAME_S = 0.25;
/** The play speeds the scene is played at to see that its speeds are the same (months a second), the seconds before the charge the clock is put
 * back to, and the seconds after the prey's fall it is watched to, and the ms between looks. */
const PACE_SPEEDS = [0.5, 12, 120], PACE_BEFORE_S = 3, PACE_AFTER_S = 3, PACE_LOOK_MS = 200;
/** The camera follows the middle of the hunter and the prey while they are within this share of the view's width, else the hunter. */
const FRAMED = 0.7;

/** The tracks the page's scenes hold, as plain numbers: each body's place name, its slot's kind row, its legs ([t0, t1, x, y, vx, vy,
 * pose]), whether it is a prey (`early`), and the walking and galloping speeds of its slot. */
const tracksOf = page => page.evaluate(() => {
  const e = window.__ew, c = e.creatures, t = e.between.live().ms / 1000, table = c.walk(t);
  return [...e.chases.tracks.values()].map(tr => {
    const slot = table.table.bySquare.get(tr.group.square)?.find(s => s.row === tr.group.slot);
    return { place: tr.place, row: tr.group.slot, rank: tr.rank, prey: tr.early, from: tr.from, end: tr.end, walkMs: slot?.walkMs ?? 0, runMs: slot?.runMs ?? 0, lengthM: tr.lengthM, legs: tr.legs.map(l => [l.t0, l.t1, l.p0[0], l.p0[1], l.v[0], l.v[1], l.pose, l.alpha]) };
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

/** Play months until the page holds a scene (a kill whose hunter is within the walk's reach of its prey), looking at each kill's prey in a
 * wide view; the tracks of the scene. */
async function findScene(page, say) {
  for (let m = 0; m < MONTHS_MOST; m++) {
    await P.between(page, 1);
    await P.look(page, { x: MIDDLE, y: MIDDLE, mpp: FIND_MPP, share: 1, real: FIND_S });
    const kills = await page.evaluate(() => {
      const e = window.__ew, table = e.creatures.walk(e.between.live().ms / 1000);
      return table ? table.table.kills.map(k => ({ sx: k.sx, sy: k.sy, row: k.preyRow, rank: k.preyRank })) : [];
    });
    say(`month ${m + 1}: ${kills.length} kills in the table`);
    for (const k of kills) {
      // (The ground of a square is read when it is looked at; a square's groups stand only then.)
      await P.look(page, { x: k.sx + 0.5, y: k.sy + 0.5, mpp: FIND_MPP, share: 1, real: FIND_S });
      await P.settle(page);
      const at = await page.evaluate(k => {
        const e = window.__ew, t = e.between.live().ms / 1000, table = e.creatures.walk(t), gs = table.groupsIn(k.sx, k.sy, t);
        const prey = gs.find(g => g.slot === k.row && k.rank >= g.ranks[0] && k.rank < g.ranks[1]);
        return prey ? prey.baseKeyOf(k.rank, t).p0.map(v => v / table.cellM) : null;
      }, k);
      if (!at) continue;
      await P.look(page, { x: at[0], y: at[1], mpp: FIND_MPP, share: 1, real: FIND_S });
      await P.settle(page);
      const tracks = await tracksOf(page);
      if (tracks.some(tr => tr.prey)) return tracks;
    }
  }
  throw new Error(`no kill became a scene in ${MONTHS_MOST} months`);
}

/** The scene played with the world running at each of `speeds` (months a second): the page's clock is put `PACE_BEFORE_S` before the charge and let
 * run, the world plays, and every `PACE_LOOK_MS` the fastest speed of the scene's bodies at that moment (from the legs the scene holds) and the fastest
 * body the live layer plays (`keys.fastestMs`) are read. Returns, for each speed, the months a second the world really ran at, and the fastest speeds. */
async function pace(page, speeds, chargeS, fallS, say) {
  const out = [];
  for (const speed of speeds) {
    await page.evaluate(({ ms, speed }) => { const e = window.__ew; window.__clock.hold(ms); e.between.hold(null); e.setSpeed(speed); if (!e.playing) e.togglePlay(); window.__clock.run(); }, { ms: 1000 * (chargeS - PACE_BEFORE_S), speed });
    const start = await page.evaluate(() => ({ year: window.__ew.world.meta.frames[0].year, ms: performance.now() }));
    let scene = 0, live = 0, last = start;
    for (;;) {
      const r = await page.evaluate(() => {
        const e = window.__ew, t = performance.now() / 1000, fast = [...e.chases.tracks.values()].map(tr => { const l = tr.legs.find(q => t >= q.t0 && t < q.t1); return l ? Math.hypot(l.v[0], l.v[1]) : 0; });
        return { t, scene: Math.max(0, ...fast), live: e.creatures.keys?.fastestMs ?? 0, year: e.world.meta.frames[0].year, ms: performance.now() };
      });
      scene = Math.max(scene, r.scene);
      live = Math.max(live, r.live);
      last = r;
      if (r.t > fallS + PACE_AFTER_S) break;
      await new Promise(done => setTimeout(done, PACE_LOOK_MS));
    }
    await page.evaluate(() => { const e = window.__ew; if (e.playing) e.togglePlay(); e.setSpeed(1); });
    const row = { speed, ran: +(12 * (last.year - start.year) / ((last.ms - start.ms) / 1000)).toFixed(2), fastestScene: +scene.toFixed(3), fastestPlayed: +live.toFixed(3) };
    say(`play ${speed} months/s (ran ${row.ran}): the fastest body of the scene ${row.fastestScene} m/s, the fastest the live layer played ${row.fastestPlayed} m/s`);
    out.push(row);
  }
  return out;
}

/** `chase OUT [--frames N]`: the film of one scene at 0.3 and 0.05 m a css px (`views`), its frames (`OUT/frames/`), the animations
 * `OUT/chase_<mpp>.gif`, a contact sheet `OUT/chase_<mpp>.png` and the numbers `OUT/chase.json` (the fastest body of the scene against its
 * slot's gait, how long each part lasts, and the scene's fastest body at each play speed of `speeds`). */
export async function chase(s, at, { px, scale, out, say, views, speeds }) {
  mkdirSync(join(out, 'frames'), { recursive: true });
  const page = await P.open(s.browser, s.url, 'site', at, { px, scale, init: CLOCK });
  await page.evaluate(() => { window.__ew.herdMarks.badges = false; });
  const tracks = await findScene(page, say), prey = tracks.find(tr => tr.prey), hunters = tracks.filter(tr => !tr.prey && tr.legs.some(l => l[6] === 3 && tr.row !== prey.row));
  const h = hunters[0], run = h.legs.find(l => l[6] === 3), dead = prey.legs.find(l => l[6] === 5), meal = h.legs.find(l => l[6] === 1);
  const chargeS = run[0], fallS = dead[0], numbers = {
    bodies: tracks.length, hunters: hunters.length, stalkS: +(chargeS - h.from).toFixed(1), chaseS: +(fallS - chargeS).toFixed(2), mealS: +(meal[1] - meal[0]).toFixed(1), backS: +(h.end - meal[1]).toFixed(1),
    gait: tracks.map(tr => ({ place: tr.place, role: tr.prey ? 'prey' : tr.row === prey.row ? 'flees' : 'hunter', walkMs: +tr.walkMs.toFixed(3), runMs: +tr.runMs.toFixed(3), fastest: +Math.max(0, ...tr.legs.map(l => Math.hypot(l[4], l[5]))).toFixed(3) })),
  };
  say(`scene: stalk ${numbers.stalkS} s, chase ${numbers.chaseS} s, meal ${numbers.mealS} s, walk back ${numbers.backS} s; ${tracks.length} bodies`);
  say(numbers.gait.map(g => `${g.place} ${g.role}: fastest ${g.fastest} m/s, run ${g.runMs}, walk ${g.walkMs}`).join('\n'));
  const cell = await page.evaluate(() => window.__ew.world.meta.cell_m), list = moments(h, chargeS, fallS), width = await page.evaluate(() => document.getElementById('cv').clientWidth);
  for (const mpp of views) {
    const shots = [];
    for (const [k, m] of list.entries()) {
      const a = placeAt(h, m.t), b = placeAt(prey, m.t), near = Math.hypot(a[0] - b[0], a[1] - b[1]) < FRAMED * width * mpp, c = near ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] : a;
      await P.look(page, { x: c[0] / cell, y: c[1] / cell, mpp, share: 1, real: m.t });
      const { png } = await P.shot(page, join(out, 'frames', `chase_${mpp}_${String(k).padStart(2, '0')}.png`));
      shots.push({ label: `${m.label}, ${mpp} m/px`, png, file: join(out, 'frames', `chase_${mpp}_${String(k).padStart(2, '0')}.png`) });
      say(`${mpp} m/px: ${m.label} (${k + 1}/${list.length})`);
    }
    encode(shots.map(f => ({ file: f.file, dt: FRAME_S })), join(out, `chase_${mpp}`));
    writeFileSync(join(out, `chase_${mpp}.png`), await sheet(s.lab, shots, 6));
    say(`${join(out, `chase_${mpp}.gif`)}`);
  }
  if (speeds.length) numbers.pace = await pace(page, speeds, chargeS, fallS, say);
  numbers.errors = page.errors;
  writeFileSync(join(out, 'chase.json'), JSON.stringify(numbers, null, 1));
  return numbers;
}
