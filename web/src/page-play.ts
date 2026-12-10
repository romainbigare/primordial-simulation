// Playing: the page's clock that steps a tape and watches the time-lapse and fire, play and pause, and god mode's switch.
import { World } from './data';
import { schedule } from './schedule';
import { between } from './between';
import { GROW_YEARS } from './boot-watch';
import { $, pageState as page } from './page-state';
import { chases, debug, fire, floodLive, god, lapse, map, panels, speed } from './page-parts';
import { setFrame, syncUi } from './page-view';

/** The map is drawn this many times a second while the time-lapse shows (its patches follow the world's frames, its fade the clock). */
const LAPSE_REDRAW_HZ = 20;
let lapseDrawn = -Infinity, lapseShown = false;
/** Tell the time-lapse how play stands at the page's time `now` (ms), and draw the map for it while it shows. */
function watchLapse(now: number): void {
  const t = between.live().ms / 1000;
  lapse.watch(speed.value, page.live !== null && page.playing, chases.running(t), t);
  const shown = lapse.share(t) > 0;
  if ((shown || lapseShown) && now - lapseDrawn >= 1000 / LAPSE_REDRAW_HZ) { lapseDrawn = now; lapseShown = shown; map.redraw(); }
}
let last = 0, acc = 0;
/** One turn of the page's clock: a tape steps its frames at the speed shown, the time-lapse, fire and floods are watched. */
export function loop(now: number): void {
  const dt = Math.min((now - last) / 1000, 0.25); last = now;
  const w = page.world;
  if (page.playing && w && !page.live) {
    acc += dt * speed.value;
    if (acc >= 1) {
      const n = Math.floor(acc); acc -= n;
      if (page.frame + n >= w.meta.frames.length - 1) { page.playing = false; syncUi(); }
      setFrame(page.frame + n);
    }
  }
  watchLapse(now);
  const burning = fire.step(now), felled = floodLive.fell(now), marked = floodLive.mark(now);
  if (burning || felled || marked) map.invalidate();
  schedule.next(loop);
}

/** A frame of the new world growing behind the loading screen: it pauses once it has grown `GROW_YEARS` (its ground may
 * still be being made). */
export function growFrame(w: World): void {
  if (w.meta.frames[0].year >= GROW_YEARS) { page.growing = false; togglePlay(); }
}

export function togglePlay(): void {
  const w = page.world;
  if (!w) return;
  // (A stroke of god mode settles first; none plays while one is under way. A paused world's ground is made again at
  // once from its last build, ground.ts `rebuild`.)
  const l = page.live;
  if (l) return god.whenSettled(() => {
    if (page.live !== l) return;
    page.playing = !page.playing; l.play(page.playing);
    debug.event('play', { on: page.playing });
    // (A pause finishes the blend under way; the frame it brings blends in as short a time.)
    if (page.playing) between.retime(1000 / speed.value, true); else between.settle();
    // (The core forgets the last stroke as the world plays on.)
    if (page.playing) god.forgetUndo(); else page.land?.tiles.rebuild(null, true);
    syncUi();
  });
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
