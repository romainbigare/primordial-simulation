// Playing: the gear the world is paced by and its hold, the page's clock that steps a tape and watches the animal view, fire and
// floods, and god mode's switch.
import { blendedBox } from './plate-grid';
import { World } from './data';
import { schedule } from './schedule';
import { between } from './between';
import { GROW_YEARS } from './boot-watch';
import { GEARS, GEAR_FAST, MONTH_MS, SCENE_SPEEDS, tapeStep } from './gear-law';
import { HOLD_BLEND_MS } from './gear-hold';
import { scene } from './scene-clock';
import { $, pageState as page } from './page-state';
import { animalView, course, debug, events, fire, floodLive, gear, god, holds, map, panels, treks } from './page-parts';
import { setFrame, syncUi } from './page-view';

/** Tell the animal view how play stands: fast above real time while the world runs, and the squares in view. The live layer is woken
 * where its looks begin to move (it draws them at a steady rate while they do, walk-source.ts, lines.ts). The treks stop where play is not fast. */
function watchView(): void {
  const v = map.view(), ms = between.now().ms, fast = effectiveGear() > 0 && page.live !== null && !holds.has();
  if (animalView.watch(fast, v.w * v.h, ms / 1000)) map.wake();
  if (!fast) treks.stop(ms);
}
let last = 0, playYear = 0, playFrame = -1;
/** One turn of the page's clock: a tape steps its frames at the speed shown, what goes on in the world after the player's
 * hand moves on (events.ts), the animal view, fire and floods are watched, and the guard lets go of a world held too long. */
export function loop(now: number): void {
  const dt = Math.min((now - last) / 1000, 0.25); last = now;
  const w = page.world;
  if (page.playing && w && !page.live) {
    const years = w.meta.frames.map(f => f.year);
    // (A frame the player moved to is where the play goes on from.)
    if (page.frame !== playFrame) playYear = years[page.frame];
    const to = tapeStep(gear.value, years, page.frame, playYear, dt);
    playYear = to.playYear; playFrame = to.frame;
    if (to.frame !== page.frame) {
      // (The last frame is drawn as the others are played; then the play stops.)
      setFrame(to.frame);
      if (to.frame >= years.length - 1) { page.playing = false; syncUi(); }
    }
  }
  events.step(now);
  watchView();
  const burning = fire.step(), felled = floodLive.fell(), marked = floodLive.mark();
  const reached = felled || marked ? floodLive.box() : null;
  if (reached && page.world) map.swept(blendedBox(reached, page.world.meta.w, page.world.meta.h));
  if (burning || felled || marked) map.invalidate();
  guard(now);
  schedule.next(loop);
}

/** A world held too long with no event and no flood's course live is let go (an event of the debug log says so): a hold
 * left standing by a fault, never one of an event that still moves. */
function guard(now: number): void {
  if (!holds.stale(now, events.busy() || course.running())) return;
  debug.event('hold-stale', { why: holds.why() });
  holds.drop('stroke'); holds.drop('course');
}

/** The gear the world is paced by: the player's, but fast while a new world grows behind the loading screen, and real time at
 * most while a tool is in the hand (a month is one call that nothing can break into: the tools answer at once). */
export function effectiveGear(): number {
  return page.growing ? GEAR_FAST : god.toolOn() ? 0 : gear.value;
}

/** The gear the worker was last told, and what its button says. */
let told = -1;
/** Tell the worker the gear to pace the world by, and the blend of the frames. A tape has no worker: the button sets its speed. */
export function applyGear(): void {
  const l = page.live;
  // (Events play at the speed of the gear the player set: a tool in the hand holds the world's months to real time, not the fire.)
  scene.setSpeed(l ? SCENE_SPEEDS[page.growing ? GEAR_FAST : gear.value] : 1);
  // (The map holds one season of the year at the fast gear the player set, a world's or a tape's, and shows the seasons again at real time.)
  between.keepSeason(!page.growing && gear.value === GEAR_FAST);
  if (l) {
    const g = effectiveGear();
    if (g !== told) {
      told = g;
      l.gear(GEARS[g].pacing);
      if (g === 0) between.retime(MONTH_MS); else between.hurry(HOLD_BLEND_MS);
      debug.event('gear', { gear: gear.value, running_at: g, name: GEARS[g].name });
    }
  }
  syncGear();
}

/** Forget the gear last told: a new world is told it anew. */
export function forgetGear(): void { told = -1; }

/** What the gear button says: its gear and the pace measured, and why the world runs slower than the gear or stands still. */
export function syncGear(): void {
  const l = page.live, limited = l !== null && !page.growing && god.toolOn() && gear.value > 0;
  gear.show(l && effectiveGear() > 0 ? l.stats.pace : 0, limited ? 'A tool in the hand: the world runs at real time' : '');
  const mark = $('pace-mark');
  mark.textContent = !l ? '' : events.waiting() ? 'saving when the tool is done' : holds.hasReason('arrival') ? 'ready to explore' : holds.hasReason('course') ? 'flood running' : holds.hasReason('stroke') ? 'tool at work' : limited ? 'real time' : '';
  mark.hidden = mark.textContent === '';
}

/** The world holds, or is let go: the worker is told; a hold shows the world as it stands, brings the blend under way to its
 * end, and makes the ground again at once from the samples built anew. */
export function holdChanged(on: boolean): void {
  page.live?.hold(on);
  if (on) { between.hurry(HOLD_BLEND_MS); page.land?.tiles.rebuild(null, true); }
  debug.event('hold', { on, why: holds.why() });
  syncGear(); syncUi();
}

/** A frame of the new world growing behind the loading screen: its first `GROW_YEARS` run at full speed, then the world goes to
 * the gear (its ground may still be being made). */
export function growFrame(w: World): void {
  if (page.referenceYear !== null) {
    const year = w.meta.frames[0].year;
    $('reference-progress').textContent = `Year ${year.toFixed(1)} of ${page.referenceYear}`;
    const bar = $<HTMLProgressElement>('reference-progress-bar'); bar.max = page.referenceYear; bar.value = year;
  } else if (w.meta.frames[0].year >= GROW_YEARS) { page.growing = false; applyGear(); }
}

/** A tape plays or pauses (a live world always runs: its gear is `applyGear`). */
export function togglePlay(): void {
  const w = page.world;
  if (!w || page.live) return;
  if (!page.playing && page.frame >= w.meta.frames.length - 1) setFrame(0);
  page.playing = !page.playing; syncUi();
  debug.event('play', { on: page.playing });
}

/** Whether god mode is on: its panel shown. */
export function godOn(): boolean { return !$('god').hidden; }
export function setGod(on: boolean): void {
  $('god').hidden = !on;
  if (on) panels.close();
  // (On a phone its panel and big button take the dock's place, style.css.)
  document.body.classList.toggle('god-on', on);
  $('god-btn').setAttribute('aria-pressed', String(on));
  if (!on) god.leave();
  debug.event('powers', { on });
}
