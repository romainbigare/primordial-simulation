// The page: its parts are made in page-parts.ts, its state is in page-state.ts, and what it does is in page-view.ts (the
// frame and layer shown), page-play.ts (play and god mode) and page-live.ts (the world open). This joins the page's
// buttons and keys to them and opens the world asked for.
import { fetchBytes } from './data';
import { installIslandCamera } from './island-camera';
import { installSound } from './sound-control';
import { CLASSES } from './earth';
import { isolate } from './isolated';
import { schedule } from './schedule';
import { PHONE, watchCovered } from './panels';
import { fillIcons, iconSvg } from './icons';
import { landBox } from './world-view';
import { listenForm } from './world-form';
import { showErrors } from './errors';
import { bootBytes, bootPlan } from './boot-watch';
import { listenKeys } from './page-keys';
import { $, pageState as page } from './page-state';
import { boot, charts, events, gear, god, holds, map, panels } from './page-parts';
import { fail, inspect, setFrame, setLayer } from './page-view';
import { godOn, loop, setGod, syncGear, togglePlay } from './page-play';
import { download, load, newWorld, openSaved, startLive, stopReference } from './page-live';

showErrors($('errors'));
$('play').innerHTML = iconSvg('play', 'go') + iconSvg('pause', 'pause');
fillIcons(document);
installSound();
installIslandCamera(map);
$('play').onclick = togglePlay;
$('reference-cancel').onclick = stopReference;
$('reference-play').onclick = () => { $('reference-arrival').hidden = true; holds.drop('arrival'); };
watchCovered([$('bar'), $('year'), document.querySelector<HTMLElement>('.world')!, $('panel-animals'), $('god-hold'), $('god-panel'), $('inspect-card'), $('timebar')], edges => map.setCovered(edges));
PHONE.addEventListener('change', () => map.setFill(PHONE.matches, page.world && landBox(page.world)));
$('clearlayer').onclick = () => setLayer(null);
/** Inspect's card, shown while its button is pressed: only then are the squares under the pointer and picked shown,
 * and a tap picks one. */
$('inspect-btn').onclick = () => {
  const on = Boolean($('inspect-card').hidden);
  $('inspect-card').hidden = !on; $('inspect-btn').setAttribute('aria-pressed', String(on));
  map.looking = on;
  if (!on) map.pick = map.hover = -1;
  inspect(); map.redraw();
};
$('god-btn').onclick = () => setGod(!godOn());
// (Between strokes: a stroke that rests settles first.)
// (A save asked while an event goes on waits till it is over, and the pace mark says so: at most about 25 s of a flood.)
$('save').onclick = () => { events.whenSettled(() => { if (page.live) { page.savesAsked.push(download); page.live.save(); } }); syncGear(); };
$('fit').onclick = () => map.fit();
$<HTMLInputElement>('chartfind').oninput = e => charts.filter((e.target as HTMLInputElement).value);
$<HTMLInputElement>('tl').oninput = e => setFrame(+(e.target as HTMLInputElement).value);
listenKeys({
  booting: () => boot.up || page.referenceYear !== null, undo: () => god.undo(), step: n => setFrame(page.frame + n), fit: () => map.fit(),
  space: shift => { if (page.live) { if (shift) gear.set(0); else gear.next(); } else togglePlay(); },
  gear: n => gear.set(n),
  escape: () => { if (!panels.close() && !god.putAway()) { setLayer(null); map.pick = -1; inspect(); map.invalidate(); } },
});
$('classes').innerHTML = CLASSES.map(([n, c]) => `<li><s style="background:${c}"></s>${n}</li>`).join('');
listenForm(() => { panels.close(); newWorld(); }, openSaved, load);

// ---- start
schedule.next(loop);
/** Open what the page's address asks for, once the page is isolated or cannot be (isolated.ts). */
function start(): void {
  const embedded = document.getElementById('world-data')?.textContent?.trim();
  // A tape (`?f=URL`), or the live world: on a saved world (`?world=URL`, a snapshot of `ew run`) or a new one.
  const asked = new URLSearchParams(location.search), url = asked.get('f'), savedUrl = asked.get('world');
  const waiting = () => fail('Drop a .ewf.gz file here, or use “Open file”.');
  if (embedded) { bootPlan(boot, 'read', 'picture'); load(Uint8Array.from(atob(embedded), c => c.charCodeAt(0)).buffer); }
  else if (url) { bootPlan(boot, 'file', 'read', 'picture'); fetchBytes(url, undefined, bootBytes(boot, 'file')).then(load, waiting); }
  else if (savedUrl) {
    bootPlan(boot, 'file', 'core', 'start', 'open', 'ground', 'picture');
    fetchBytes(savedUrl, undefined, bootBytes(boot, 'file')).then(startLive).catch(e => fail(String(e instanceof Error ? e.message : e)));
  } else {
    bootPlan(boot, 'core', 'start', 'land', 'ground', 'grow', 'picture');
    startLive(null).catch(e => fail(`${String(e instanceof Error ? e.message : e)}. Drop a .ewf.gz file here, or use “Open file”.`));
  }
}
void isolate().then(start);
