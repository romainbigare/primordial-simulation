// `flood`: the god tools of water (Tsunami, Flood) played on a saved world by the page's own code and filmed.
// The tool's hands are the page's: god mode is turned on, the tool picked and a stroke begun and ended by the functions a
// finger calls (web/src/god.ts `start`, `end`), the page's clock held at each time of the film (clock.mjs), so the wave, the
// storm stand where they stand at that time. Each film is one event at one view: the world opened again,
// the stroke played, a picture at each time, then the world stepped one and two months.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as P from './page.mjs';
import { numbers, sheet } from './lab.mjs';
import { CLOCK, holdAt, letRun, nowOf } from './clock.mjs';
import { encode } from './encode.mjs';
import { watch, quiet, whole, waiting, pause, summary, beat } from './film-page.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms));

/** The speed of events at gear `g` (web/src/gear-law.ts `SCENE_SPEEDS`). */
const SCENE_SPEEDS = [1, 32];
/** A time of the event at real time (s since the stroke began) at gear `gear`: the hand's own time (the stroke's hold) stays, what
 * comes after it plays `SCENE_SPEEDS` times faster. */
const atGear = (t, hold, gear) => (t <= hold ? t : hold + (t - hold) / SCENE_SPEEDS[gear]);

/** The tools a scene may name, by its key: the tool's name in the page's menu. */
const TOOLS = { tsunami: 'Tsunami', flood: 'Flood', meteor: 'Meteor shower', fire: 'Fire', stomp: 'Stomp', flick: 'Flick' };
/** How many months the world is stepped after the event, for the pictures of the water going away. */
const MONTHS = [1, 2];
/** The longest wait for the world's worker to answer a stroke, or for a program of the water to be made (a heavy one takes minutes on a machine with no graphics card), ms. */
const ANSWER_MOST_MS = 1500000;
/** After the worker answered, the wait for the frame it posts with its answer, ms. */
const FRAME_MS = 700;
/** A picture is taken once the page has stood whole this many looks in a row, and the wait that is told of after this long, ms. */
const CALM = 3, SLOW_MS = 60000;
/** How long a picture of the film shows in the animation, s; the pictures of the months show for `MONTH_SHOWN_S`. */
const MONTH_SHOWN_S = 1.2;
/** A swipe through a herd starts this far west of its middle, m (a close swipe throws only tens of m). */
const SWIPE_LEAD_M = 6;
/** The hand of a swipe is seen at a place each this many ms. */
const SWIPE_MOVE_MS = 15;

/** The times (s since the stroke began) of a film's pictures: `n` evenly from `from` to `to`. */
const evenly = (n, to, from = 0) => Array.from({ length: n }, (_, k) => +(from + (to - from) * k / Math.max(n - 1, 1)).toFixed(3));
/** Views this near or nearer (m a pixel) look at the scene's land the flood reaches (`land`), not at its brush. */
const NEAR_MPP = 4;
/** Views this near or nearer film the run-in (`run_in`: from and to, s), where the water moves from frame to frame. */
const RUN_IN_MPP = 0.5;
/** Views this near or nearer look at the open ground the flood covers and leaves (`open`: no canopy over it), where the
 * water itself shows close up. */
const OPEN_MPP = 0.1;
/** Where a view of `scene` at `mpp` m a pixel looks, squares: at the scene's place named `aim` (`--aim`) where given. */
const viewOf = (scene, mpp, aim) => (aim && scene[aim]) || (mpp <= OPEN_MPP && scene.open) || (mpp <= NEAR_MPP && scene.land) || scene.view || scene.at;
/** The times of a film of `scene` at `mpp` m a pixel, `n` pictures: over its run-in near, else over its whole span. */
const timesOf = (scene, mpp, n) => mpp <= RUN_IN_MPP && scene.run_in ? evenly(n, scene.run_in[1], scene.run_in[0]) : evenly(n, scene.span);

/** Wait until the world's worker has answered what the stroke asked and the map is whole (the page's clock held at `ms`),
 * then take its picture to `file` (none: the time is only played). The map redraws at each frame while the waves or the storm
 * are on show: it is let draw till then and held still after, so the picture is of the time held. `say` hears what the page waits for when it takes long. */
async function frame(page, ms, file, say, loop = false) {
  if (loop) return file ? drawnAt(page, ms, file, say) : null;
  await page.evaluate(pause, false);
  await holdAt(page, ms);
  await page.evaluate(() => window.__ew.map.invalidate());
  const t0 = Date.now();
  let calm = 0, told = 0, drawn = null;
  while (calm < CALM) {
    if (Date.now() - t0 > ANSWER_MOST_MS) throw new Error(`the picture at ${ms} ms was not whole after ${ANSWER_MOST_MS / 1000} s`);
    if (Date.now() - t0 > told + SLOW_MS) { told += SLOW_MS; say(`    waiting ${told / 1000} s: ${JSON.stringify(await page.evaluate(waiting))}${page.errors.length ? ` page errors: ${JSON.stringify(page.errors.slice(-3))}` : ''}`); }
    await page.evaluate(beat);
    const done = await page.evaluate(quiet) && await page.evaluate(whole);
    // (The frames that came are drawn once each, then the page stands still for the picture.)
    const came = await page.evaluate(() => window.__ew.course.frames.at(-1)?.time ?? null);
    if (done && came !== drawn) { drawn = came; await page.evaluate(() => window.__ew.map.invalidate()); calm = 0; continue; }
    calm = done ? calm + 1 : 0;
    await sleep(done ? 250 : 500);
  }
  await sleep(FRAME_MS);
  if (!file) return null;
  await page.evaluate(pause, true);
  await holdAt(page, ms);
  return (await P.shot(page, file, { away: true })).png;
}

/** A scene whose effect redraws the map at every frame (a shower, a fire brush) never lets it rest (`Map.settled`): its picture
 * is taken once the core answered, no program is being made, and the map composed a frame at the time held after the effect's own
 * frames ran there (`TICKS_MS` after the clock was held). */
const TICKS_MS = 2000, FRAME_WAIT_MS = 90000;
async function drawnAt(page, ms, file, say) {
  await page.evaluate(pause, false);
  await holdAt(page, ms);
  const t0 = Date.now();
  let told = 0;
  for (let round = 0; round < 2; round++) {
    await sleep(TICKS_MS);
    await page.evaluate(() => { const m = window.__ew.map; m.invalidate(); window.__seen = window.__ew.reads().composed; });
    const round0 = Date.now();
    // (A frame drawn after the clock was held is waited for `FRAME_WAIT_MS` at most: a map that is asked to draw at every frame may not finish one while a slow card is busy, and then stands as the last drawn.)
    while ((Date.now() - round0 < FRAME_WAIT_MS && !(await page.evaluate(() => { return window.__ew.reads().composed !== window.__seen; }))) || !(await page.evaluate(quiet))) {
      if (Date.now() - t0 > ANSWER_MOST_MS) throw new Error(`the picture at ${ms} ms was not drawn after ${ANSWER_MOST_MS / 1000} s`);
      if (Date.now() - t0 > told + SLOW_MS) { told += SLOW_MS; say(`    waiting ${told / 1000} s: ${JSON.stringify(await page.evaluate(waiting))}${page.errors.length ? ` page errors: ${JSON.stringify(page.errors.slice(-3))}` : ''}`); }
      await page.evaluate(beat);
      await sleep(250);
    }
  }
  await sleep(TICKS_MS);
  await page.evaluate(pause, true);
  await holdAt(page, ms);
  return (await P.shot(page, file, { away: true, drawn: true })).png;
}

/** What the page and the core hold of the event now: see film-page.mjs `summary`. */
const snap = page => page.evaluate(summary);

/** Play one event of `scene` of `set` at `mpp` m a pixel on `page`, which stands on the world `at` (the world opened again),
 * and film it: the stroke held `scene.hold` s, a picture at each of `times` (s since it began; those before `from` are played
 * but not taken), with a second `pair` s after each where given (`frame_NN_pair.png`: how the surface moves between two
 * pictures), and one after each of `MONTHS`. The pictures go to `dir` as `frame_NN.png`; each one's labels and numbers
 * are returned, with the sheet's items. */
async function play(s, page, at, scene0, mpp, { times, from, months, pair, aim: named, dir, say, gear, off }) {
  let scene = scene0;
  await letRun(page);
  await P.reopen(page, `${s.url}/${at}`, 0);
  await page.evaluate(watch);
  let aim = viewOf(scene, mpp, named);
  // `scene.herd`: the biggest group of animals in view at 1 m a pixel about the scene's place is where the film looks and the stroke is made (the press `scene.at`: a tap's on its middle, a swipe's starting `SWIPE_LEAD_M` west of it, so the strip crosses it).
  if (scene.herd) {
    await P.look(page, { x: aim[0], y: aim[1], mpp: 1 });
    await P.settle(page);
    await sleep(3000);
    const found = await page.evaluate(lead => {
      const e = window.__ew, sq = e.god.page.squareM(), t = performance.now() / 1000, groups = (e.walkSource.listed ?? []).slice().sort((a, b) => b.census.shown - a.census.shown);
      if (!groups.length) return null;
      const [mx, my] = groups[0].middleAt(t);
      return { at: [(mx - lead) / sq, my / sq], shown: groups[0].census.shown };
    }, scene.tool === 'flick' ? SWIPE_LEAD_M : 0);
    if (!found) throw new Error(`no animals in view about ${aim}`);
    say(`  herd of ${found.shown} found, pressed at ${found.at.map(v => v.toFixed(3))}`);
    scene = { ...scene, at: found.at };
    aim = found.at;
  }
  await P.look(page, { x: aim[0], y: aim[1], mpp });
  await P.settle(page);
  await page.evaluate(({ label, radius, setting }) => {
    const e = window.__ew, t = e.godTool(label);
    e.setGod(true); e.god.pick(t);
    if (radius) e.god.radius = radius;
    if (setting !== undefined) t.setting().pick(setting);
  }, { label: TOOLS[scene.tool], radius: scene.radius, setting: scene.setting });
  await P.settle(page);
  await page.evaluate(g => window.__ew.setGear(g), gear);
  // `--off edit`: the blow's ask never reaches the core (answered empty); `--off jolt`: the map is not shaken.
  if (off === 'edit') await page.evaluate(() => { window.__ew.live.blow = () => window.__ew.events.brushed({ cells: [], changed: false, slain: [] }); });
  if (off === 'jolt') await page.evaluate(() => { window.__ew.events.shake = () => [0, 0]; });
  const origin = await nowOf(page);
  await holdAt(page, origin);
  // `scene.sink`: no stroke; one thrown body (a deer of `len` m) flies from `from` to `to` (squares, `to` in water) from 0.3 s on, with its splash, as a flick lays one.
  if (scene.sink) {
    await page.evaluate(sink => {
      const e = window.__ew, sq = e.god.page.squareM(), ms = e.scene.ms() + 300, seconds = 1.2, to = sink.to.map(v => v * sq), from = sink.from.map(v => v * sq);
      e.slainSource.kept.push({ id: 900001, x: to[0], y: to[1], ent: sink.ent, len: sink.len, angle: 1, cause: 'broken', born: ms - 800, worldS: e.walkSource.last?.worldS ?? 0, stroke: 900001, seed: 0.3, drift: null, frozen: null,
        flight: { x0: from[0], y0: from[1], x1: to[0], y1: to[1], t0: ms, seconds, apexM: 6, turns: 1.5 }, look: 'animal', leaf: [0, 0, 0], sinks: true });
      const real = (ms + 1000 * seconds) / 1000;
      e.events.fx.events.add({ kind: 'clods', stroke: 900001, at: sink.to, t0S: real, lifeS: 2.2, size: sink.len / 2, seed: 7, a: 0, b: 0, c: -1 });
    }, scene.sink);
  } else await page.evaluate(([x, y]) => { if (!window.__ew.god.start(x, y)) throw new Error('god mode took no stroke'); }, scene.at);
  // A swipe is the hand moving on from the press (`scene.swipe`: the css px it moves by east and south, the ms it takes, and the css px a wave on the way goes to each side), seen every `SWIPE_MOVE_MS`, the clock held at each:
  // `hand(ms)` plays the moves till then.
  const [east = 0, south = 0, lasts = 0, wave = 0] = scene.swipe ?? [], far = Math.hypot(east, south), px = await page.evaluate(() => window.__ew.god.view.drawnAt[2]);
  let moved = 0;
  const hand = async ms => {
    while (moved < lasts && origin + moved + SWIPE_MOVE_MS <= ms) {
      moved = Math.min(moved + SWIPE_MOVE_MS, lasts);
      const k = moved / lasts, side = (wave * Math.sin(2 * Math.PI * k)) / far;
      await holdAt(page, origin + moved);
      await page.evaluate(([x, y]) => window.__ew.god.move(x, y), [scene.at[0] + (k * east - side * south) / px, scene.at[1] + (k * south + side * east) / px]);
    }
  };
  const out = [], items = [];
  let ended = !!scene.sink;
  const take = async (label, ms, dt, paired = false) => {
    const k = out.length, name = `frame_${String(k).padStart(2, '0')}`, file = join(dir, `${name}.png`), t0 = Date.now();
    const png = await frame(page, ms, file, say, scene.loop);
    const shown = { label, file, dt, ...(await numbers(s.lab, png)), ...(await snap(page)) };
    out.push(shown); items.push({ label: `${scene.name} ${mpp} m/px ${label}`, png });
    if (paired && pair) {
      const second = join(dir, `${name}_pair.png`);
      items.push({ label: `${scene.name} ${mpp} m/px ${label} +${pair} s`, png: await frame(page, ms + 1000 * pair, second, say, scene.loop) });
      shown.pair = second;
    }
    say(`  ${label}: ${((Date.now() - t0) / 1000).toFixed(0)} s, blue ${shown.blue} %, flooded ${shown.flood.samples} samples, ${shown.flood.standing_m3} m³ standing`);
  };
  const dt = times.length > 1 ? times[1] - times[0] : 1;
  for (const t of times) {
    await hand(origin + 1000 * Math.min(t, scene.hold));
    if (!ended && t > scene.hold) { ended = true; await holdAt(page, origin + 1000 * scene.hold); await endStroke(page, say, scene.loop ? origin + 1000 * t : null); }
    if (t >= from) await take(`t=${t.toFixed(2)} s`, origin + 1000 * t, dt, true);
    else await frame(page, origin + 1000 * t, null, say, scene.loop);
  }
  if (!ended) await endStroke(page, say);
  await afterStroke(page);
  for (const [i, m] of months.entries()) {
    await letRun(page);
    await P.step(page, m - (months[i - 1] ?? 0));
    await holdAt(page, await nowOf(page));
    await take(`+${m} month${m > 1 ? 's' : ''}`, await nowOf(page), MONTH_SHOWN_S);
  }
  return { frames: out, items };
}

/** The stroke ends as a finger lifts: the tool lays its last paint and the world settles; wait for the core's answers (the
 * live layers beaten meanwhile, so a flood's course asks for the frames of the time held). */
async function endStroke(page, say, then = null) {
  await page.evaluate(() => window.__ew.god.end());
  // (Of a scene whose effects land in the time that passes: the clock goes on to `then` once the stroke let go.)
  if (then !== null) await holdAt(page, then);
  const t0 = Date.now();
  let told = 0;
  while (Date.now() - t0 < ANSWER_MOST_MS && !(await page.evaluate(quiet))) {
    if (Date.now() - t0 > told + SLOW_MS) { told += SLOW_MS; say(`    the stroke's end waits ${told / 1000} s: ${JSON.stringify(await page.evaluate(waiting))}`); }
    await page.evaluate(beat);
    await sleep(250);
  }
  const lain = await page.evaluate(() => { const c = {}; for (const b of window.__ew.slainSource.bodies()) c[`${b.look}/${b.cause}`] = (c[`${b.look}/${b.cause}`] ?? 0) + 1; return c; });
  say(`  bodies laid: ${JSON.stringify(lain)}`);
}

/** God mode is put away, the world's own frame shown: what the film goes on from. */
async function afterStroke(page) {
  await page.evaluate(() => window.__ew.setGod(false));
  await sleep(FRAME_MS);
}

/** `flood OUT [--scenes NAME] [--only A,B] [--views M,M] [--frames 22 | --times S,S,...] [--pair S] [--gear 0..1]`: each scene of the set
 * filmed at each of its views (`film` of the set), then at each of its `still` views (taken once the event is over: the
 * water left standing), with a second picture `--pair` s after each of the event's; the frames of each film, a contact
 * sheet and an animation, and `OUT/flood.json`. */
export async function film(out, { set, name, scenes, flags, s, px, scale, say, at }) {
  const gear = +(flags.gear ?? 0), frames = +(flags.frames ?? 22), pair = flags.pair ? +flags.pair : 0, only = flags.views?.split(',').map(Number), result = { set: name, world: at, px, films: {} };
  mkdirSync(out, { recursive: true });
  const page = await P.open(s.browser, s.url, 'site', at, { px, scale, init: CLOCK, months: 0 });
  await page.evaluate(watch);
  for (const scene of scenes) {
    const views = [...(scene.views ?? set.views).map(mpp => [mpp, false]), ...(scene.still ?? set.still).map(mpp => [mpp, true])].filter(([mpp]) => !only || only.includes(mpp));
    for (const [mpp, still] of views) {
      const key = `${scene.name}_${mpp}`, dir = join(out, key), t0 = Date.now(), times = (flags.times ? flags.times.split(',').map(Number) : timesOf(scene, mpp, frames)).map(t => +atGear(t, scene.hold, gear).toFixed(3));
      say(`${key}: ${scene.about}`);
      mkdirSync(dir, { recursive: true });
      // (A view whose first picture comes late plays the stroke through the film's times before it: the waves go out
      // only as the clock runs.)
      const shown = still ? (scene.stills ?? [scene.span, scene.span + 0.5, scene.span + 1]).map(t => atGear(t, scene.hold, gear)) : times, from = shown[0];
      const r = await play(s, page, at, scene, mpp, { gear, times: [...evenly(frames, scene.span).map(t => atGear(t, scene.hold, gear)).filter(t => t < from), ...shown], from, months: scene.months ?? MONTHS, pair, aim: flags.aim, dir, say, off: flags.off });
      writeFileSync(join(out, `${key}.png`), await sheet(s.lab, r.items, 6));
      encode(r.frames.map(f => ({ file: f.file, dt: f.dt })), join(out, key));
      const local = f => f?.slice(out.length + 1);
      result.films[key] = { about: scene.about, tool: scene.tool, at: scene.at, mpp, still, frames: r.frames.map(({ file, pair: second, ...f }) => ({ ...f, file: local(file), ...(second ? { pair: local(second) } : {}) })) };
      writeFileSync(join(out, 'flood.json'), JSON.stringify({ ...result, errors: page.errors }, null, 1));
      say(`${key}: ${((Date.now() - t0) / 1000).toFixed(0)} s, ${r.frames.length} pictures`);
    }
  }
  say(`flood ${name}: ${page.errors.length} page errors; ${join(out, 'flood.json')}`);
}
