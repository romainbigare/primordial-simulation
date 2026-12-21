// A separate entry point for coast.html. It never starts a replay on navigation or reload.
import './main';
import { COAST_SITES, coastRoute, type CoastSite } from './coast-route';
import { debug, holds, map, panels } from './page-parts';
import { pageState } from './page-state';
import { schedule } from './schedule';

/** A long frame cannot skip a stop in the route. */
const COAST_STEP_MS = 100;
// Let a new island reach the normal starting year. Saved worlds begin held at their recorded year.
function holdCoastWorld(): void {
  if (!pageState.world || pageState.growing) { schedule.next(holdCoastWorld); return; }
  holds.add('look', performance.now());
}
if (new URLSearchParams(location.search).get('world')) holds.add('look', performance.now());
else schedule.next(holdCoastWorld);
const coastBox = document.createElement('section');
coastBox.className = 'glass coast';
coastBox.setAttribute('aria-label', 'Coastal rendering test');
const coastSite = document.createElement('select'), coastRun = document.createElement('button'), coastNote = document.createElement('span');
coastSite.setAttribute('aria-label', 'Test location');
const coastNames = { shallow: 'Shallows', shoal: 'Shoal', land: 'Dry land', deep: 'Deep water' };
for (const key of COAST_SITES) coastSite.add(new Option(coastNames[key], key));
coastNote.textContent = 'Paused · Run records a zoom. Use Debug Stop to save.';
coastNote.setAttribute('role', 'status');
coastRun.textContent = 'Run';
coastBox.append(coastSite, coastRun, coastNote);
document.body.append(coastBox);

let coastTask = 0;
function finishCoast(completed: boolean): void {
  if (!coastTask) return;
  schedule.cancel(coastTask); coastTask = 0;
  debug.event('coast-end', { completed });
  coastRun.textContent = 'Run'; coastSite.disabled = false;
  coastNote.textContent = (completed ? 'Finished.' : 'Cancelled.') + ' Use Debug Stop to save.';
  if (!completed) map.fit();
}

function runCoast(site: CoastSite): void {
  const world = pageState.world, land = pageState.land;
  if (!world || !land || !pageState.live || pageState.growing || pageState.layer || world.meta.w !== 32 ||
      world.meta.h !== 32 || world.meta.cell_m !== 2000 || world.meta.seed !== 1 || world.meta.shape !== 'Highlands') {
    coastNote.textContent = 'Use Earth view on the seed 1 Highlands world, 32 × 32.';
    return;
  }
  panels.close();
  debug.beginRoute({ site });
  coastSite.disabled = true; coastRun.textContent = 'Cancel';
  let elapsed = 0, last = performance.now(), scale = 0;
  const step = (now: number) => {
    if (pageState.land !== land || !debug.recording || document.hidden) { finishCoast(false); return; }
    elapsed += Math.max(0, Math.min(COAST_STEP_MS, now - last)); last = now;
    const v = coastRoute(site, elapsed / 1000);
    if (v.mpp !== scale) {
      map.centreOn(v.x, v.y, v.mpp); scale = v.mpp;
      coastNote.textContent = 'Recording · ' + scale.toPrecision(3) + ' m/px';
    }
    if (v.done) finishCoast(true);
    else coastTask = schedule.next(step);
  };
  coastTask = schedule.next(step);
}
coastRun.onclick = () => coastTask ? finishCoast(false) : runCoast(coastSite.value as CoastSite);
document.addEventListener('visibilitychange', () => { if (document.hidden) finishCoast(false); });
document.addEventListener('pointerdown', e => { if (!coastBox.contains(e.target as Node)) finishCoast(false); }, true);
