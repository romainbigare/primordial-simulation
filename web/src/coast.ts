// A separate entry point for coast.html. It never starts a replay on navigation or reload.
import './main';
import { coastYear, CROSSING_DATES, crossingDate } from './coast-date';
import { BOOK, total } from './cost';
import { COAST_MODES, coastMode } from './coast-mode';
import { COAST_SITES, coastRoute, type CoastSite, type CoastSpeed } from './coast-route';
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
else if (coastYear === null) schedule.next(holdCoastWorld);
const coastBox = document.createElement('section');
coastBox.className = 'glass coast';
coastBox.setAttribute('aria-label', 'Coastal rendering test');
const coastSite = document.createElement('select'), coastRun = document.createElement('button'), coastNote = document.createElement('span');
coastSite.setAttribute('aria-label', 'Test location');
const coastNames = { shallow: 'Shallows', shoal: 'Shoal', land: 'Dry land', deep: 'Deep water', east: 'East shore', crossing: 'Shore crossing',
  southwest: 'Southwest centred pinch', 'near-shore': 'Southwest near-shore pinch' };
for (const key of COAST_SITES) coastSite.add(new Option(coastNames[key], key));
const coastSpeed = document.createElement('select');
coastSpeed.setAttribute('aria-label', 'Pinch speed');
coastSpeed.add(new Option('Quick pinch', 'quick'));
coastSpeed.add(new Option('Slow pinch', 'slow'));
if (new URLSearchParams(location.search).get('speed') === 'slow') coastSpeed.value = 'slow';
const coastSelect = document.createElement('select');
coastSelect.setAttribute('aria-label', 'Rendering test');
for (const [key, title] of Object.entries(COAST_MODES)) coastSelect.add(new Option(title, key));
coastSelect.value = coastMode;
const query = new URLSearchParams(location.search), requestedSite = query.get('site');
const coastMonth = document.createElement('select');
coastMonth.setAttribute('aria-label', 'Simulation month');
for (const [key, label] of Object.entries(CROSSING_DATES)) coastMonth.add(new Option(label, key));
coastMonth.value = crossingDate(query);
coastMonth.hidden = coastYear === null;
coastMonth.onchange = reloadTest;
if (COAST_SITES.some(s => s === requestedSite)) coastSite.value = requestedSite!;
function showPinchSpeed(): void { coastSpeed.hidden = coastSite.value !== 'southwest' && coastSite.value !== 'near-shore'; }
coastSite.onchange = () => {
  if ((coastSite.value === 'crossing') !== (requestedSite === 'crossing')) reloadTest();
  else showPinchSpeed();
};
showPinchSpeed();
coastSelect.onchange = reloadTest;
function reloadTest() {
  if (debug.recording) {
    coastSelect.value = coastMode;
    coastMonth.value = crossingDate(query);
    coastSite.value = COAST_SITES.find(s => s === requestedSite) ?? COAST_SITES[0];
    showPinchSpeed();
    coastNote.textContent = 'Save with Debug Stop before changing tests.';
    return;
  }
  const url = new URL(location.href);
  url.searchParams.set('mode', coastSelect.value);
  if (coastSite.value === 'crossing') url.searchParams.set('month', coastMonth.value);
  else url.searchParams.delete('month');
  url.searchParams.set('site', coastSite.value);
  url.searchParams.set('speed', coastSpeed.value);
  location.replace(url);
}
coastNote.textContent = coastYear === null ? 'Paused · Changing tests reloads the world. Run records a zoom.'
  : `Year ${coastYear.toFixed(4)} · Run records the crossing. Changing a test reloads the world.`;
coastNote.setAttribute('role', 'status');
coastRun.textContent = 'Run';
coastBox.append(coastSite, coastMonth, coastSelect, coastSpeed, coastRun, coastNote);
document.body.append(coastBox);

let coastTask = 0;
function coastReading() {
  return { at: performance.now(), composed: map.composed, cpu: total(BOOK.compose),
    year: pageState.world?.meta.frames[pageState.frame].year, resources: pageState.drawing?.resources() };
}
let coastStart: ReturnType<typeof coastReading>;
function finishCoast(completed: boolean): void {
  if (!coastTask) return;
  schedule.cancel(coastTask); coastTask = 0;
  const end = coastReading(), duration = end.at - coastStart.at, count = end.composed - coastStart.composed;
  const rate = duration > 0 ? 1000 * count / duration : 0;
  debug.event('coast-end', {
    completed, site: coastSite.value, mode: coastMode, speed: coastSpeed.value, elapsed_ms: duration, composed: count,
    start_year: coastStart.year, end_year: end.year, start_resources: coastStart.resources, end_resources: end.resources,
    compositions_per_s: rate, mean_compose_cpu_ms: count > 0 ? (end.cpu - coastStart.cpu) / count : null,
  });
  coastRun.textContent = 'Run'; coastMonth.disabled = coastSelect.disabled = coastSite.disabled = coastSpeed.disabled = false;
  const memory = end.resources ? ` · ${(end.resources.bytes / 2 ** 20).toFixed(1)} MiB in GL buffers and textures` : '';
  coastNote.textContent = (completed ? `${rate.toFixed(1)} map draws/s${memory}.` : 'Cancelled.') + ' Use Debug Stop to save.';
  if (!completed) map.fit();
}

function runCoast(site: CoastSite): void {
  const world = pageState.world, land = pageState.land;
  if (!world || !land || !pageState.live || pageState.growing || pageState.layer || world.meta.w !== 32 ||
      world.meta.h !== 32 || world.meta.cell_m !== 2000 || world.meta.seed !== 1 || world.meta.shape !== 'Highlands') {
    coastNote.textContent = 'Use Earth view on the seed 1 Highlands world, 32 × 32.';
    return;
  }
  const year = world.meta.frames[pageState.frame].year;
  if (!pageState.saved && coastYear !== null && Math.abs(year - coastYear) > 1e-9) {
    coastNote.textContent = 'Wait for the crossing month. Reload if growth was cancelled.'; return;
  }
  panels.close();
  const speed = coastSpeed.value as CoastSpeed;
  debug.beginRoute({ site, mode: coastMode, speed, year: year.toFixed(4), month: pageState.saved ? 'saved' : coastYear === null ? 'start' : coastMonth.value });
  coastMonth.disabled = coastSelect.disabled = coastSite.disabled = coastSpeed.disabled = true; coastRun.textContent = 'Cancel';
  coastStart = coastReading();
  let elapsed = 0, last = coastStart.at;
  const place = (v: ReturnType<typeof coastRoute>) => {
    map.centreOn(v.x, v.y, v.mpp);
    coastNote.textContent = 'Recording · ' + v.mpp.toPrecision(3) + ' m/px';
    return v;
  };
  let view = place(coastRoute(site, 0, speed));
  const step = (now: number) => {
    if (pageState.land !== land || !debug.recording || document.hidden) { finishCoast(false); return; }
    elapsed += Math.max(0, Math.min(COAST_STEP_MS, now - last)); last = now;
    const v = coastRoute(site, elapsed / 1000, speed);
    if (v.mpp !== view.mpp || v.x !== view.x || v.y !== view.y) view = place(v);
    if (v.done) finishCoast(true);
    else coastTask = schedule.next(step);
  };
  coastTask = schedule.next(step);
}
coastRun.onclick = () => coastTask ? finishCoast(false) : runCoast(coastSite.value as CoastSite);
document.addEventListener('visibilitychange', () => { if (document.hidden) finishCoast(false); });
document.addEventListener('pointerdown', e => { if (!coastBox.contains(e.target as Node)) finishCoast(false); }, true);
