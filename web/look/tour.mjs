// A local, playable copy of the built page on a scene set's saved world.
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { OUT, ROOT, SCRIPT_END } from './page.mjs';
import { dates, worlds } from './worlds.mjs';

/** Copy the page and snapshot into a new folder under out/look/tours, with a selector for the set's views. */
export function tour(out, { name, set, world, scenes }) {
  if (!scenes.length) throw new Error(`tour ${name} has no selected scenes`);
  const root = join(OUT, 'tours'), path = resolve(out), rel = relative(root, path);
  if (!rel || rel.startsWith('..' + sep) || rel === '..' || rel.startsWith(sep)) throw new Error(`tour OUT must be a new folder under ${root}`);
  if (existsSync(path)) throw new Error(`tour OUT already exists: ${path}`);
  const dist = process.env.LOOK_DIST ?? join(ROOT, 'web/dist');
  const html = readFileSync(join(dist, 'index.html'), 'utf8'), end = html.lastIndexOf(SCRIPT_END);
  if (end < 0) throw new Error('The page has no script end for the tour.');
  const at = worlds(set.world, world, dates(world))[world.at];
  const stops = scenes.flatMap(s => (s.views ?? set.views).map(mpp => ({ name: s.name, at: s.at, mpp })));
  const script = `
if (new URLSearchParams(location.search).get('world') === 'world.bin.gz') {
 holds.add('look', performance.now());
 let cancelled = false, box = null;
 const remove = () => { cancelled = true; holds.drop('look'); box?.remove(); };
 document.addEventListener('submit', remove, { once: true, capture: true });
 document.addEventListener('change', e => { if (e.target instanceof HTMLInputElement && e.target.type === 'file') remove(); }, true);
 document.addEventListener('drop', remove, { once: true, capture: true });
 boot.lifted.then(async () => {
  const live = pageState.live, world = pageState.world, months = ${world.step ?? 1};
  if (cancelled || !live || !world || !pageState.saved) { remove(); return; }
  if (months > 0) {
    const target = world.meta.frames[0].year + months / 12 - 1e-6;
    live.step(months);
    const until = performance.now() + 600000;
    while (!cancelled && pageState.live === live && pageState.saved && pageState.world && pageState.world.meta.frames[0].year < target && performance.now() < until)
      await new Promise(resolve => setTimeout(resolve, 100));
    if (cancelled || pageState.live !== live || !pageState.saved || !pageState.world || pageState.world.meta.frames[0].year < target) { remove(); return; }
  }
  const stops = ${JSON.stringify(stops).replaceAll('<', '\\u003c')};
  box = document.createElement('div');
  Object.assign(box.style, { position: 'fixed', zIndex: '100', top: '76px', left: '50%', transform: 'translateX(-50%)', width: 'max-content', maxWidth: 'calc(100vw - 32px)', display: 'flex', alignItems: 'center', gap: '6px', background: '#202c29', color: '#fff', padding: '6px 9px', borderRadius: '8px', font: '14px system-ui', boxShadow: '0 2px 8px #0005' });
  box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Showcase controls');
  const select = document.createElement('select'); select.setAttribute('aria-label', 'Showcase place');
  Object.assign(select.style, { maxWidth: 'calc(100vw - 120px)', minWidth: '0', font: 'inherit', color: 'inherit', background: '#354940', border: '1px solid #789184', borderRadius: '4px', padding: '4px' });
  for (const stop of stops) { const option = document.createElement('option'); option.textContent = stop.name[0].toUpperCase() + stop.name.slice(1) + ' · ' + stop.mpp + ' m/px'; select.append(option); }
  box.append(select);
  const play = document.createElement('button');
  Object.assign(play.style, { flexShrink: '0', font: 'inherit', color: 'inherit', background: '#354940', border: '1px solid #789184', borderRadius: '4px', padding: '4px 7px' });
  const showPlay = () => { const paused = holds.hasReason('look'); play.textContent = paused ? 'Play' : 'Pause'; play.setAttribute('aria-label', paused ? 'Play world' : 'Pause world'); };
  play.onclick = () => { if (holds.hasReason('look')) holds.drop('look'); else holds.add('look', performance.now()); showPlay(); };
  showPlay(); box.append(play); document.body.append(box);
  const go = () => { const stop = stops[select.selectedIndex], cv = document.getElementById('cv'), s = pageState.world.meta.cell_m / stop.mpp;
    map.lookAt(stop.at[0], stop.at[1], s, cv.clientWidth / 2, cv.clientHeight / 2); };
  gear.set(0); select.onchange = go; go();
 });
}
`;
  mkdirSync(dirname(path), { recursive: true });
  mkdirSync(path);
  cpSync(dist, path, { recursive: true });
  cpSync(join(OUT, at), join(path, 'world.bin.gz'));
  const page = html.slice(0, end) + script + html.slice(end);
  writeFileSync(join(path, 'index.html'), page.replace('<head>', `<head><script>if (!location.search) history.replaceState(null, '', '?world=world.bin.gz');</script>`));
  console.log(`tour ${name}: ${path}/index.html (serve the folder over HTTP)`);
}
