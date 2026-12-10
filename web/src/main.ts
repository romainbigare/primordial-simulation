import { World, YEAR_MONTHS, gunzip, parse, fmt, fmtYear, unitText, fetchBytes } from './data';
import { Speed } from './speed';
import { TrailBook } from './trail-book';
import { CLASSES, GROUND_LAYERS, mapFields, rampFor, rampCss, wetOf } from './earth';
import { MapView, View } from './map';
import { schedule } from './schedule';
import type { HeldGpu } from './gpu';
import { MapLook } from './field-window';
import { Charts } from './charts';
import { Live, Stats } from './live';
import { FloodCourse } from './flood-course';
import { FloodLive } from './flood-live';
import { GroundTiles, GroundOf } from './ground';
import { Land } from './land';
import { CoverSlots, THINGS_PX } from './slots';
import { Vegetation } from './vegetation';
import { Bodies } from './bodies';
import { Creatures } from './creatures';
import { HerdMarks } from './herd-badges';
import { LapseView } from './lapse-view';
import { Lapse } from './timelapse';
import { Chases } from './walk/walk-chases';
import { AnimalsPanel } from './animals-panel';
import { Flames } from './flames';
import { Fire } from './fire';
import { God } from './god';
import { BrushOverlay } from './brush-overlay';
import type { SeaMask } from './brush-wave';
import { FireFront } from './front';
import { nearestFrame, setTimeline } from './timeline';
import { godClasses } from './god-tools';
import { PHONE, Panels, watchCovered } from './panels';
import { fillIcons, iconSvg } from './icons';
import { textureLegend } from './soil';
import { Inspector, layerLabel } from './inspect';
import { LayerTiles } from './layer-tiles';
import { worldPicture } from './pictures';
import { Numbers } from './numbers';
import { fillForm, readForm, listenForm, type WorldAsked } from './world-form';
import { showErrors } from './errors';
import { Boot } from './boot';
import { BOOT_MS, BootWatch, GROW_RATE, GROW_YEARS, bootBytes, bootPlan } from './boot-watch';
import { SeaMasks } from './sea-mask';
import { pageOverlay } from './page-overlay';
import { landBox, worldSeconds } from './world-view';
import { listenKeys } from './page-keys';
import { DebugLog } from './debug';
import { saveFile } from './save-file';
import { between } from './between';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
/** The layers of the soil's grain, shown with the texture classes' legend (soil.ts). */
const GRAIN_LAYERS = ['coarse', 'fine'];
/** Time the view rests before the worker is asked for the things of the window in view, ms. */
const ASK_MS = 150;
/** The time the frame a flood's course was laid in comes in over the last, ms: a few real seconds, as a month's fade. */
const LAID_FADE_MS = 3000;
let world: World | null = null;
let live: Live | null = null;
let frame = 0, playing = false, layer: string | null = null;

const map = new MapView($<HTMLCanvasElement>('cv'), () => inspect(), () => inspect(), v => { debug.viewed(v); viewSoon(v); });
/** The settings of the form the live world was made with (null: none, or a saved world). */
let worldAsked: WorldAsked | null = null;
/** Who asked for each save of the live world not yet answered, in the order asked (the worker answers in turn): the
 * Save button (a download) or the debug log (a snapshot kept in its zip). */
let savesAsked: ((gz: Uint8Array<ArrayBuffer>, year: number) => void)[] = [];
/** The debug log of this session (debug.ts). */
const debug = new DebugLog($<HTMLButtonElement>('dbg-btn'), $<HTMLButtonElement>('dbg-flag'), $('dbg-note'), $('map'), {
  world: () => world && { meta: world.meta, from: live ? (saved ? 'saved' : 'new') : 'tape', asked: live && !saved ? worldAsked : null },
  year: () => world?.meta.frames[frame].year ?? null,
  playing: () => playing, busy: () => boot.up || growing, speed: () => speed.value, layer: () => layer,
  tool: () => (live && godOn() ? god.brushNow() : null),
  view: () => map.view(), placeAt: (x, y) => map.placeAt(x, y),
  tiles: (x = 0, y = 0) => {
    const t = land?.tiles;
    if (!t) return null;
    const [depth, col, row] = t.tileAt(x, y);
    return { depth, col, row, kept: t.count(), toCome: t.toCome() };
  },
  stats: () => live?.stats ?? null,
  gpu: () => drawing && { name: drawing.about(), drawnAt: map.drawnAt },
  snapshot: () => {
    const l = live;
    // (Asked at once, never after a stroke settles: the world as the core holds it now, which the log's flag records.)
    return l && new Promise(resolve => { savesAsked.push((gz, year) => resolve({ gz, year })); l.save(); });
  },
  picture: () => map.picture(),
  redraw: () => map.invalidate(),
});
/** The live map: the ground's tiles and the cells' table (live world only). */
let land: Land | null = null;
/** The core's WebAssembly, for the worker that makes the ground's tiles of each new world. */
let coreWasm: ArrayBuffer | null = null;
/** Whether the live world stands on a saved world (a snapshot of `ew run`), not a new one. */
let saved = false;
let viewTimer = 0;
/** The slots of cover of the window in view, asked for when the map is close (live world only), and the window asked for. */
const slots = new CoverSlots();
let thingsKey = '';
/** Fire on the live map: its scars, flames and smoke. */
/** The animals' state the layers share: the trails, the kills' scenes and the time-lapse. */
const trailBook = new TrailBook(), chases = new Chases(), lapse = new Lapse();
const fire = new Fire(trailBook);
map.fire = fire;
trailBook.changed = () => map.forgetAround();
trailBook.more = () => map.invalidate();
// (While a burn of god mode plays the plants stand as they were till its front has passed: they are let go once it
// played out, `repaint`; the pictures about the view show it as it was.)
fire.played = begun => { if (!begun) repaint(); map.forgetAround(); };
/** The cover of the live map (with no layer shown), its plants scorched on fresh scars. */
const vegetation = new Vegetation(fire);
/** The animals over it (the takers of the core's frames). */
const creatures = new Creatures(chases, trailBook, lapse);
/** The herds marked over the map by hand (badges, rings, trails). */
const herdMarks = new HerdMarks(trailBook, lapse);
/** What the map shows over the animals while play is fast: where each kind lives and where it moves (lapse-view.ts). */
const lapseView = new LapseView(creatures, lapse, () => herdMarks.trails);
const flames = new Flames(fire);
/** A flood's course in the core (waves that come ashore, a storm) and the water it draws on the live layer. */
const course = new FloodCourse(() => live?.course ?? null, () => map.wake());
const floodLive = new FloodLive(course, () => vegetation.cover());
creatures.field = () => vegetation.cover()?.field ?? null;
herdMarks.walk = nowS => creatures.walk(nowS);
/** The bodies of the takers that god mode killed. */
const bodies = new Bodies(creatures, fire);
map.layer = vegetation;
map.live.layers = [floodLive, creatures, bodies, flames];
/** God mode: the tools that edit the live world (live world only), shown while the god button is pressed. */
const front = new FireFront(fire);
const god = new God({
  holdBox: $('god-hold'), panel: $('god-panel'), redraw: () => map.redraw(), squareM: () => world?.meta.cell_m ?? 1,
  picked: () => { if (playing) togglePlay(); }, close: () => setGod(false), burnt: (b, strike, lit, hot) => front.burnt(b, strike, lit, hot),
  slain: (records, stroke) => bodies.slain(records, stroke), struck: (at, craterM) => bodies.struck(at, craterM), undid: stroke => bodies.undo(stroke),
  aim: () => (PHONE.matches && world ? map.sightAt() : null), course,
  ground: () => [live?.version ?? 0, land?.told ?? 0], burning: () => fire.playing(),
  stroked: (began, at, tool, radiusM) => debug.event(began ? 'stroke-start' : 'stroke-end', { sq: at.map(v => Math.round(v * 100) / 100), tool, radius_m: radiusM }),
  landAt: at => { const m = seaMask(); return m !== null && at[0] >= 0 && at[1] >= 0 && at[0] < m.w && at[1] < m.h && !m.sea[Math.floor(at[1]) * m.w + Math.floor(at[0])]; },
}, () => live, godClasses(() => live?.kinds ?? []));
god.listen($<HTMLCanvasElement>('cv'));
/** The sea's squares of the world open now (the waves' shore). */
const seaMasks = new SeaMasks();
const seaMask = (): SeaMask | null => (world ? seaMasks.of(world, frame) : null);
/** The effects of the god tools over the map, in one canvas and one GPU made when the first shows: the brush's fire, the
 * waves (and the map shaken as they break and as meteors land, `God.shake`), the meteor shower and the storm. */
const brushes = new BrushOverlay($('cv'), seaMask);
const mapBox = $('map');
/** The flash of a blast over the map (the Jolt's, jolt.ts). */
const flash = mapBox.appendChild(Object.assign(document.createElement('div'), { className: 'flash' }));
flash.style.display = 'none';
map.overlay = pageOverlay({ map, slots, god, brushes, lapseView, herdMarks, mapBox, flash, godShown: () => live !== null && godOn(), squareM: () => world?.meta.cell_m ?? 1 });
map.paint = { on: () => godOn() && god.toolOn(), direct: () => !god.aiming(), start: (x, y) => live !== null && godOn() && !god.aiming() && god.start(x, y), move: (x, y) => god.move(x, y), end: () => god.end() };
/** The GPU that draws the map (null: none yet, or the page cannot draw it). */
let drawing: HeldGpu | null = null;
map.onScale = () => { if (live) showStats(live.stats); };
map.ready.then(g => { drawing = g; if (!g) fail('This browser has no WebGL2, so the map cannot be drawn.'); });
slots.listen($<HTMLCanvasElement>('cv'), () => inspect());
const inspector = new Inspector($('inspect-card'), $('inspect'), $('texture'), map, slots);
function inspect(): void { inspector.show(world, frame); }
const numbers = new Numbers($('meta'), $('state'), $('cost'), $('costs'), () => showStats(live?.stats ?? null));
/** The layers' tiles in the Layers panel. */
const layerTiles = new LayerTiles($('layers'), n => setLayer(layer === n ? null : n));
/** The world's numbers in the World panel (`s`: the live world's, none for a tape). */
function showStats(s: Stats | null): void {
  const m = world?.meta;
  numbers.show(s, m ? { meta: m, year: m.frames[frame].year, playing, speed: speed.value, land, drawing, drawnAt: map.drawnAt } : null);
}
const charts = new Charts($('charts'), year => world && setFrame(nearestFrame(world.meta, year)));
/** The loading screen, over the page till the map first stands whole. */
const boot = new Boot($('boot'), () => bootWatch.watch({ world, drawing, land, growing }));
const bootWatch = new BootWatch(boot, map);
/** Whether the new world runs behind the loading screen for its first years. */
let growing = false;
/** A frame of the new world growing behind the loading screen: it pauses once it has grown `GROW_YEARS` (its ground may
 * still be being made). */
function growFrame(w: World): void {
  if (w.meta.frames[0].year >= GROW_YEARS) { growing = false; togglePlay(); }
}

// ---- loading
async function load(buf: ArrayBuffer): Promise<void> {
  let next: World;
  try {
    next = parse(await gunzip(buf));
  } catch (e) { return fail(String(e instanceof Error ? e.message : e)); }
  boot.at('read', 1);
  live?.stop(); live = null;
  land = vegetation.land = creatures.land = flames.land = floodLive.land = null; map.setLand(null);
  world = next;
  setMode(false);
  setup(world);
  debug.newWorld();
}
const say = (t: string) => { $('msg').textContent = t; $('msg').hidden = !t; };
/** Say what went wrong, with the loading screen lifted at once so it is read. */
const fail = (t: string) => { say(t); boot.end(true); };
showErrors($('errors'));

/** The live world or a tape: what only one of them has is shown, and the speeds are its own. */
function setMode(isLive: boolean): void {
  document.querySelectorAll<HTMLElement>('.live-only').forEach(el => (el.hidden = !isLive));
  document.querySelectorAll<HTMLElement>('.tape-only').forEach(el => (el.hidden = isLive));
  if (!isLive) setGod(false);
  speed.setMode(isLive);
  live?.rate(speed.value);
}

function setup(w: World): void {
  const m = w.meta;
  say('');
  // A new live world plays at once: behind the loading screen at `GROW_RATE` for its first `GROW_YEARS` (`watchBoot`),
  // then at the speed shown once the screen lifts (`PICTURE_MOST_MS` at most after, and at once on a failure, `fail`).
  // A saved one opens paused at its date, to be looked at.
  playing = false; layer = null;
  if (live && !saved && boot.up) {
    const l = live;
    growing = true;
    l.rate(GROW_RATE);
    boot.lifted.then(() => { if (live !== l) return; growing = false; l.rate(speed.value); if (!playing) togglePlay(); });
  }
  if (live && !saved) togglePlay();
  if (boot.up) boot.world(w);
  inspector.newWorld(m.w * m.h);
  map.setWorld(m.w, m.h, m.cell_m, m.globe ? { north: m.lat_north, south: m.lat_south } : null);
  $('wseed').textContent = String(m.seed);
  worldPicture($<HTMLCanvasElement>('ball'), w);
  layerTiles.build(w, m.layers.map(l => l.name).filter(n => !/^ground_[rgb]$/.test(n)));
  map.setFill(PHONE.matches, landBox(w));
  const years = m.frames.map(f => f.year);
  if (!live) charts.set(m.series, m.series_units, years);
  setTimeline(m, setFrame);
  between.arrive(worldSeconds(w, 0), 0, false);
  setFrame(0); setLayer(null); syncUi();
}

// ---- state changes
function setFrame(f: number): void {
  if (!world) return;
  frame = Math.min(Math.max(f, 0), world.meta.frames.length - 1);
  const y = world.meta.frames[frame].year;
  $<HTMLInputElement>('tl').value = String(frame);
  $('year').innerHTML = `<b>Year ${fmtYear(Math.floor(y))}</b><small>month ${Math.floor((y - Math.floor(y)) * YEAR_MONTHS) + 1}</small>`;
  document.body.dataset.year = String(y);
  if (!live) { charts.setYear(y); showStats(null); between.arrive(worldSeconds(world, frame), 0, false); }
  repaint();
}

/** Draw frame `frame` in the view shown; the map's classes come back from the GPU for the inspector. */
function repaint(): void {
  if (!world) return;
  // (The map's squares are made only once drawn: the live map draws them for its classes alone.)
  const w = world, f = frame, look = mapLook(), wet = wetOf(w, f);
  map.setMap(() => mapFields(w, f, wet));
  if (land && live) land.set(w, live.cells!, live.takeDischarge(), wet, look);
  if (land && live) land.plumesIn(live.plumes);
  if (land && live) land.floodIn(live.flood);
  if (land && live) land.tiles.rebuild(live.takeRelief(), !playing);
  if (layer || !live || !fire.playing()) vegetation.set(!layer && live ? w : null, live?.cells ?? null);
  creatures.set(!layer && live ? w : null, live?.takers ?? null);
  const herdCells = herdMarks.set(!layer && live ? w : null, live?.takers ?? null, land?.tiles ?? null);
  if (herdCells) animalsPanel.set(w, herdCells);
  fire.set(land && live ? w : null);
  map.setLook(look);
  inspector.painted();
  inspect();
  if (panels.isOpen($('panel-map'))) layerTiles.draw(w, f, wet.sea);
}


/** What the map draws: the Earth view, or a layer over it. */
function mapLook(): MapLook {
  return { mode: layer ? 'layer' : 'earth', layer: layer ?? '', ramp: layer ? rampFor(layer) : [], ground: GROUND_LAYERS.get(layer ?? '') ?? 0 };
}

function setLayer(n: string | null): void {
  layer = n;
  const r = $('ramp'); r.hidden = !n;
  $('texture').hidden = !GRAIN_LAYERS.includes(n ?? '');
  $('texture').innerHTML = GRAIN_LAYERS.includes(n ?? '') ? textureLegend(null) : '';
  if (n && world) {
    const l = world.meta.layers[world.index.get(n)!], lut = world.lut[world.index.get(n)!];
    $('rampname').textContent = layerLabel(n);
    $('rampbar').style.background = rampCss(rampFor(n));
    [0, 128, 255].forEach((b, k) => ($('ramp').querySelectorAll('.lbl span')[k].textContent = fmt(lut[b])));
    $('rampunit').textContent = [unitText(l.unit), l.scale === 'log' ? 'log scale' : ''].filter(t => t).join(', ');
  }
  syncUi(); repaint();
  debug.event('layer', { layer: n });
}

function syncUi(): void {
  layerTiles.mark(layer);
  showStats(live?.stats ?? null);
  $('play').classList.toggle('playing', playing);
  $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play');
}

/** Whether god mode is on: its panel shown. */
function godOn(): boolean { return !$('god').hidden; }
function setGod(on: boolean): void {
  $('god').hidden = !on;
  if (on) panels.close();
  // (On a phone its panel and big button take the dock's place, style.css.)
  document.body.classList.toggle('god-on', on);
  $('god-btn').setAttribute('aria-pressed', String(on));
  if (!on) god.reset();
  debug.event('powers', { on });
}

// ---- playback
/** The map is drawn this many times a second while the time-lapse shows (its patches follow the world's frames, its fade the clock). */
const LAPSE_REDRAW_HZ = 20;
let lapseDrawn = -Infinity, lapseShown = false;
/** Tell the time-lapse how play stands at the page's time `now` (ms), and draw the map for it while it shows. */
function watchLapse(now: number): void {
  const t = between.live().ms / 1000;
  lapse.watch(speed.value, live !== null && playing, chases.running(t), t);
  const shown = lapse.share(t) > 0;
  if ((shown || lapseShown) && now - lapseDrawn >= 1000 / LAPSE_REDRAW_HZ) { lapseDrawn = now; lapseShown = shown; map.redraw(); }
}
let last = 0, acc = 0;
function loop(now: number): void {
  const dt = Math.min((now - last) / 1000, 0.25); last = now;
  if (playing && world && !live) {
    acc += dt * speed.value;
    if (acc >= 1) {
      const n = Math.floor(acc); acc -= n;
      if (frame + n >= world.meta.frames.length - 1) { playing = false; syncUi(); }
      setFrame(frame + n);
    }
  }
  watchLapse(now);
  const burning = fire.step(now), felled = floodLive.fell(now), marked = floodLive.mark(now);
  if (burning || felled || marked) map.invalidate();
  schedule.next(loop);
}
function togglePlay(): void {
  if (!world) return;
  // (A stroke of god mode settles first; none plays while one is under way. A paused world's ground is made again at
  // once from its last build, ground.ts `rebuild`.)
  const l = live;
  if (l) return god.whenSettled(() => {
    if (live !== l) return;
    playing = !playing; l.play(playing);
    debug.event('play', { on: playing });
    // (A pause finishes the blend under way; the frame it brings blends in as short a time.)
    if (playing) between.retime(1000 / speed.value, true); else between.settle();
    // (The core forgets the last stroke as the world plays on.)
    if (playing) god.forgetUndo(); else land?.tiles.rebuild(null, true);
    syncUi();
  });
  if (!playing && frame >= world.meta.frames.length - 1) setFrame(0);
  playing = !playing; acc = 0; syncUi();
  debug.event('play', { on: playing });
}

// ---- wiring
$('play').innerHTML = iconSvg('play', 'go') + iconSvg('pause', 'pause');
fillIcons(document);
$('play').onclick = togglePlay;
const panels = new Panels($('cv'), p => { if (p === $('panel-map') && world) layerTiles.draw(world, frame, wetOf(world, frame).sea); });
/** The share of the free map's narrower side a herd Find flies to takes. */
const FIND_SHARE = 0.4;
/** The Animals panel: Find flies the map to a herd, in the middle of the map's part above the panel on a phone. */
const animalsPanel = new AnimalsPanel($('panel-animals'), herdMarks, (x, y, wide) => {
  if (!world) return;
  const cellM = world.meta.cell_m, sheet = $('panel-animals'), r = sheet.getBoundingClientRect();
  const bottom = PHONE.matches && panels.isOpen(sheet) ? r.top : mapBox.clientHeight;
  const across = Math.min(mapBox.clientWidth, bottom) * FIND_SHARE;
  map.lookAt(x / cellM, y / cellM, (cellM * across) / wide, mapBox.clientWidth / 2, bottom / 2);
}, () => map.redraw());
map.tapped = (x, y) => { const d = herdMarks.herdUnder(x, y); if (d) animalsPanel.lookAtHerd(d); return d !== null; };
animalsPanel.centre = () => { const [x, y] = map.sightAt(), m = world?.meta.cell_m ?? 1; return [x * m, y * m]; };
const speed = new Speed($('speed-btn'), $('panel-speed'), s => { live?.rate(s); between.retime(1000 / s, playing); debug.event('speed', { months_per_s: s }); });
watchCovered([$('bar'), $('year'), $('god-hold'), $('god-panel'), $('inspect-card'), $('timebar')], edges => map.setCovered(edges));
PHONE.addEventListener('change', () => map.setFill(PHONE.matches, world && landBox(world)));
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
$('save').onclick = () => god.whenSettled(() => { if (live) { savesAsked.push(download); live.save(); } });
$('fit').onclick = () => map.fit();
$<HTMLInputElement>('chartfind').oninput = e => charts.filter((e.target as HTMLInputElement).value);
$<HTMLInputElement>('tl').oninput = e => setFrame(+(e.target as HTMLInputElement).value);
listenKeys({
  booting: () => boot.up, undo: () => god.undo(), togglePlay, step: n => setFrame(frame + n), fit: () => map.fit(),
  escape: () => { if (!panels.close() && !god.putAway()) { setLayer(null); map.pick = -1; inspect(); map.invalidate(); } },
});
$('classes').innerHTML = CLASSES.map(([n, c]) => `<li><s style="background:${c}"></s>${n}</li>`).join('');

// ---- start

/** The live world: the core's WebAssembly (ew.wasm, beside the page) in a worker; the saved world `from`, or a new one
 * of the seed, size and variety from the page. */
async function startLive(from: ArrayBuffer | null): Promise<void> {
  // (Asked of the server each time, never from the browser's cache: a page of one build on the core of another reads
  // layers the core does not make, and draws nothing.)
  const wasm = await fetchBytes('ew.wasm', { cache: 'no-cache' }, bootBytes(boot, 'core'));
  coreWasm = wasm.slice(0);
  const q = new URLSearchParams(location.search);
  fillForm(q);
  live?.stop();
  world = null; savesAsked = [];
  const l = live = new Live($('worker-src').textContent ?? '', wasm, {
    ready: () => (from ? openSaved(from) : newWorld()),
    world: w => { world = w; bodies.clear(); land = vegetation.land = creatures.land = flames.land = floodLive.land = landOf(w); course.forget(); map.setLand(land); thingsKey = ''; slots.set(null); god.reset(); god.forgetUndo(); setup(w); land?.tiles.view(map.view()); showStats(l.stats); debug.newWorld(); },
    things: data => { if (live === l && world) slots.set(data); },
    frame: (stats, changed, edited) => {
      if (live !== l) return;
      // A playing world's frame blends in over the last in the time to the next (one month at the speed asked), after the
      // blend under way is done (between.ts); an edit's frame is shown at once, but that of a flood's course laid comes in
      // over `LAID_FADE_MS` as a month's does (the plants its sheet drowned die in; its water, on the live layer, does not
      // fade).
      const apply = () => {
        if (live !== l || !world) return;
        if (changed && !edited) fire.still();
        debug.worldFrame(changed && !edited);
        if (changed && edited && course.laid()) between.fadeIn(worldSeconds(world, 0), LAID_FADE_MS);
        else if (changed) between.arrive(worldSeconds(world, 0), 1000 / speed.value, !edited && !growing && !document.hidden);
        if (changed) setFrame(0);
        if (changed && growing) growFrame(world);
        if (edited) { map.showNow(); course.shown(); }
        front.frame(world);
        groundBusy();
        showStats(stats);
      };
      if (changed && !edited) between.whenDone(apply); else apply();
    },
    brushed: r => { if (live === l) god.brushed(r); },
    settled: r => { if (live === l) god.settled(r); },
    undone: () => { if (live === l) fire.still(); },
    preview: p => { if (live === l && land) { land.preview(p); map.showNow(); } },
    relief: () => { if (live === l) land?.tiles.rebuild(l.takeRelief(), true); },
    saved: (gz, year) => { if (live === l) (savesAsked.shift() ?? download)(gz, year); },
    error: text => { playing = false; syncUi(); fail(text); },
  });
  boot.wait('start', BOOT_MS.start);
  // (While its first years grow behind the loading screen, the world does not wait for the map to draw its frames.)
  l.drawn = () => (growing ? Promise.resolve() : map.shown());
  setMode(true);
  say('Making the world…');
}
/** The view's tiles of the ground are asked for at once; once the view rests, the worker is asked for its things. */
function viewSoon(v: View): void {
  if (!live || !world) return;
  land?.tiles.view(v);
  schedule.cancel(viewTimer);
  viewTimer = schedule.after(ASK_MS, () => thingsOf(v));
}
/** The live map of world `w`: its ground's tiles, made by a worker of their own from the world's seed and size, or from
 * the saved world it stands on. */
function landOf(w: World): Land | null {
  const m = w.meta;
  if (!coreWasm || !m.tiles || !m.laws || !m.samples || m.square_depth === undefined) return null;
  const parts = live?.takeGround() ?? null, ground: GroundOf = parts ? { parts } : { seed: m.seed, size: m.w, band: [m.lat_south, m.lat_north], drawn: m.shape === 'Drawn' };
  const tiles = new GroundTiles($('tiles-src').textContent ?? '', coreWasm.slice(0), ground, { w: m.w, h: m.h, cell_m: m.cell_m, square_depth: m.square_depth }, m.tiles, live?.version ?? 0, shown => {
    if (shown) map.invalidate();
    herdMarks.retile(() => map.redraw());
    land?.tell(live);
    groundBusy();
    if (live) showStats(live.stats);
  }, fail);
  return new Land(tiles, m.laws, m.samples, live?.version ?? 0);
}
/** While the world stands still, its ground in view is being made again from samples built anew. */
function groundBusy(): void {
  $('busy').hidden = !(live && land && !playing && live.version !== land.told);
}
/** From `THINGS_PX` pixels a square on, the core is asked for the slots of cover of the window in view. */
function thingsOf(v: View): void {
  const at: [number, number, number, number] | null = v.s >= THINGS_PX && v.w > 0 && v.h > 0 ? [v.x, v.y, v.w, v.h] : null;
  const key = JSON.stringify(at);
  if (!live || key === thingsKey) return;
  thingsKey = key;
  if (!at) slots.set(null);
  live.things(at);
}

/** Hand the viewer the live world saved (`gz`, a snapshot file of `ew run`) of year `year` to keep, named as `ew run`
 * names its snapshots (`snap_YYYYY_MM.bin.gz`). */
function download(gz: Uint8Array<ArrayBuffer>, year: number): void {
  const months = Math.floor(year * YEAR_MONTHS + 1e-6), name = `snap_${String(Math.floor(months / YEAR_MONTHS)).padStart(5, '0')}_${String(months % YEAR_MONTHS).padStart(2, '0')}.bin.gz`;
  void saveFile(name, new Blob([gz], { type: 'application/gzip' }));
}

/** Whether a banded world was made in this session: the first one makes the planet's air too, which takes a while. */
let banded = false;
function newWorld(): void {
  const { seed, size, band, drawn, variety, soft } = worldAsked = readForm();
  playing = false; saved = false;
  const air = band[0] < band[1] && !banded;
  say(air ? 'Making the world, and once the air of the planet around it (a few seconds)…' : 'Making the world…');
  boot.wait('land', air ? BOOT_MS.air : BOOT_MS.land, air ? 'and the air of the planet' : '');
  banded ||= band[0] < band[1];
  live?.newWorld(seed, size, band, drawn, variety, soft);
}
/** Stand the live world on the saved world `gz` (the gzip of a snapshot of `ew run`). */
function openSaved(gz: ArrayBuffer): void {
  playing = false; saved = true;
  say('Opening the saved world…');
  boot.wait('open', BOOT_MS.open);
  live?.open(gz);
}
listenForm(() => { panels.close(); newWorld(); }, openSaved, load);

schedule.next(loop);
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
