// Playing: the gear the world is paced by and its hold, the page's clock that steps a tape and watches the time-lapse, fire and
// floods, and god mode's switch.
import { World } from './data';
import { schedule } from './schedule';
import { between } from './between';
import { GROW_YEARS } from './boot-watch';
import { GEARS, GEAR_FULL, REAL_RATE, SCENE_SPEEDS } from './gear-law';
import { HOLD_BLEND_MS } from './gear-hold';
import { scene } from './scene-clock';
import { $, pageState as page } from './page-state';
import { chases, course, debug, fire, floodLive, gear, god, holds, lapse, map, panels } from './page-parts';
import { setFrame, syncUi } from './page-view';

/** The map is drawn this many times a second while the time-lapse shows (its patches follow the world's frames, its fade the clock). */
const LAPSE_REDRAW_HZ = 20;
/** The time a month takes at real time, ms: the blend of a frame at gear 0 lasts as long. */
export const MONTH_MS = 1000 / REAL_RATE;
let lapseDrawn = -Infinity, lapseShown = false;
/** Tell the time-lapse how play stands at the page's time `now` (ms), and draw the map for it while it shows. */
function watchLapse(now: number): void {
  const t = between.live().ms / 1000;
  lapse.watch(effectiveGear(), page.live !== null && !holds.has(), chases.running(t), t);
  const shown = lapse.share(t) > 0;
  if ((shown || lapseShown) && now - lapseDrawn >= 1000 / LAPSE_REDRAW_HZ) { lapseDrawn = now; lapseShown = shown; map.redraw(); }
}
let last = 0, acc = 0;
/** One turn of the page's clock: a tape steps its frames at the speed shown, the time-lapse, fire and floods are watched, and
 * the guard lets go of a world held too long. */
export function loop(now: number): void {
  const dt = Math.min((now - last) / 1000, 0.25); last = now;
  const w = page.world;
  if (page.playing && w && !page.live) {
    acc += dt * gear.tapeSpeed;
    if (acc >= 1) {
      const n = Math.floor(acc); acc -= n;
      if (page.frame + n >= w.meta.frames.length - 1) { page.playing = false; syncUi(); }
      setFrame(page.frame + n);
    }
  }
  watchLapse(now);
  const burning = fire.step(), felled = floodLive.fell(), marked = floodLive.mark();
  if (burning || felled || marked) map.invalidate();
  guard(now);
  schedule.next(loop);
}

/** A world held too long with no finger down is let go: the flood's course is laid and the stroke settled first, then the hold
 * ends (an event of the debug log says so). */
function guard(now: number): void {
  if (!holds.stale(now, god.stroking())) return;
  debug.event('hold-stale', { why: holds.why() });
  holds.restamp(now);
  course.finish();
  god.whenSettled(() => { holds.drop('stroke'); holds.drop('course'); });
}

/** The gear the world is paced by: the player's, but full while a new world grows behind the loading screen, and real time at
 * most while a tool is in the hand (a month is one call that nothing can break into: the tools answer at once). */
export function effectiveGear(): number {
  return page.growing ? GEAR_FULL : god.toolOn() ? 0 : gear.value;
}

/** The gear the worker was last told, and what its button says. */
let told = -1;
/** Tell the worker the gear to pace the world by, and the blend of the frames. A tape has no worker: the button sets its speed. */
export function applyGear(): void {
  const l = page.live;
  // (Events play at the speed of the gear the player set: a tool in the hand holds the world's months to real time, not the fire.)
  scene.setSpeed(l ? SCENE_SPEEDS[page.growing ? GEAR_FULL : gear.value] : 1);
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
  mark.textContent = !l ? '' : holds.hasReason('course') ? 'flood running' : holds.hasReason('stroke') ? 'tool at work' : limited ? 'real time' : '';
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
  if (w.meta.frames[0].year >= GROW_YEARS) { page.growing = false; applyGear(); }
}

/** A tape plays or pauses (a live world always runs: its gear is `applyGear`). */
export function togglePlay(): void {
  const w = page.world;
  if (!w || page.live) return;
  if (!page.playing && page.frame >= w.meta.frames.length - 1) setFrame(0);
  page.playing = !page.playing; acc = 0; syncUi();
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
  if (!on) god.reset();
  debug.event('powers', { on });
}
