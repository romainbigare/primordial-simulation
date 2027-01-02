import { AnimalInteractions } from './animal-interactions';
// The parts of the page, made once and joined: the map, the layers drawn over it (plants, animals, fire, floods, bodies),
// god mode and its effects, the debug log, and the panels. What they ask of the page's actions (page-view.ts,
// page-play.ts, page-live.ts) they ask by name when it happens, so the parts and the actions refer to each other.
import { windAt } from './land-wind';
import { Gear } from './gear';
import { WorldHold } from './gear-hold';
import { REAL_RATE } from './gear-law';
import { TrailBook } from './trail-book';
import { BlowBook } from './blow-book';
import { wetOf } from './earth';
import { MapView } from './map';
import { Charts } from './charts';
import { FloodCourse } from './flood-course';
import { FloodLive } from './flood-live';
import { LogLive } from './log-live';
import { CoverSlots } from './slots';
import { Vegetation } from './vegetation';
import { SlainSource } from './source-slain';
import { blowPorts } from './blow-ports';
import { SpriteLayer } from './sprite-layer';
import { ChaseSource } from './source-chase';
import { WalkSource } from './walk-source';
import { AnimalStore } from './animal-store';
import { HerdSet } from './herd-set';
import { AnimalView } from './animal-view';
import { Lines } from './lines';
import { Treks } from './treks';
import { WayIndex } from './way-index';
import { Signs } from './signs';
import { Chases } from './walk/walk-chases';
import { AnimalsPanel } from './animals-panel';
import { FOLLOW_MS, MOST_PX_PER_M } from './map-camera';
import { framed } from './take-me';
import { Flames } from './flames';
import { Fire } from './fire';
import { God } from './god';
import { WorldEvents } from './events';
import type { GodPage, Run } from './god-types';
import type { Gpu } from './gpu';
import { AirGround } from './air-frame';
import { MeteorLayer } from './air-meteor';
import { StormLayer } from './air-storm';
import { WaveLayer, type SeaMask } from './air-wave';
import { BlowLayer } from './air-blow';
import { BrushFireLayer } from './air-fire';
import { blowSpec, meteorSpec, stormSpec, waveSpec } from './tool-specs';
import { FireFront } from './front';
import type { ToolEventKind } from './tool-events';
import { nearestFrame } from './timeline';
import { godClasses } from './god-tools';
import { showResult } from './event-result';
import { sound } from './sound';
import { heardAt } from './sound-cues';
import { PHONE, Panels } from './panels';
import { Inspector } from './inspect';
import { LayerTiles } from './layer-tiles';
import { Numbers } from './numbers';
import { Boot } from './boot';
import { detailFailure } from './detail';
import { BootWatch } from './boot-watch';
import { SeaMasks } from './sea-mask';
import { pageOverlay } from './page-overlay';
import { DebugLog } from './debug';
import { $, pageState as page } from './page-state';
import { applyGear, godOn, holdChanged, setGod } from './page-play';
import { fail, inspect, repaint, setFrame, setLayer, showStats } from './page-view';
import { viewSoon } from './page-live';
import { iconSvg } from './icons';
import { explorePlaces } from './explore';
import { ExploreRoute, matchingRoute } from './explore-route';

/** The share of the free map's narrower side a herd Find flies to takes. */
const FIND_SHARE = 0.4;

export const map = new MapView($<HTMLCanvasElement>('cv'), () => inspect(), () => inspect(), v => { debug.viewed(v); viewSoon(v); });
/** The debug log of this session (debug.ts). */
export const debug = new DebugLog($<HTMLButtonElement>('dbg-btn'), $<HTMLButtonElement>('dbg-flag'), $('dbg-note'), $('map'), {
  world: () => page.world && { meta: page.world.meta, from: page.live ? (page.saved ? 'saved' : 'new') : 'tape', asked: page.live && !page.saved ? page.worldAsked : null },
  year: () => page.world?.meta.frames[page.frame].year ?? null,
  playing: () => (page.live ? !holds.has() : page.playing), busy: () => boot.up || page.growing, least: () => REAL_RATE, gear: () => gear.value, held: () => holds.why(), probeMs: () => page.live?.probeMs ?? 0, layer: () => page.layer,
  markSeen: m => map.markSeen(m), drawnBodies: () => slainSource.drawn(),
  tool: () => (page.live && godOn() ? god.brushNow() : null),
  view: () => map.view(), placeAt: (x, y) => map.placeAt(x, y),
  depth: () => page.land ? map.depthShown() : null,
  tiles: () => {
    const t = page.land?.tiles;
    return t ? { depth: map.depthShown(), kept: t.count(), toCome: t.lacking().lacking } : null;
  },
  screens: map.screens, renderState: compact => ({ ...map.renderState(compact), walk_groups: walkSource.groupsHeld }), composed: () => map.composed, plates: () => map.gauges(),
  stats: () => page.live?.stats ?? null,
  groundThreads: () => page.land?.tiles.threads() ?? null,
  resources: () => page.drawing?.resources(),
  gpu: () => page.drawing && { name: page.drawing.about() },
  snapshot: () => {
    const l = page.live;
    // (Asked at once, never after a stroke settles: the world as the core holds it now, which the log's flag records.)
    return l && new Promise(resolve => { page.savesAsked.push((gz, year) => resolve({ gz, year })); l.save(); });
  },
  picture: () => map.picture(),
  redraw: () => map.invalidate(),
});
/** The slots of cover of the window in view, asked for when the map is close (live world only). */
export const slots = new CoverSlots();
/** The animals' state the layers share: the trails, the kills' scenes and the animal view (which look the animals have). */
export const trailBook = new TrailBook(), chases = new Chases(), animalView = new AnimalView();
/** Fire on the live map: its scars, flames and smoke. */
export const fire = new Fire();
map.fire = fire;
map.trails = trailBook;
trailBook.changed = squares => map.changed(squares);
/** The marks of the small god tools on the ground (blow-book.ts): a mark that is new, gone or older draws the plates it touches again. */
export const blowBook = new BlowBook();
map.blows = blowBook;
blowBook.changed = (squares, hand) => map.marked(squares, hand);
fire.swept = squares => map.swept(squares);
// (While a burn of god mode plays the plants stand as they were till its front has passed: they are let go once it
// played out, `repaint`; the pictures about the view show it as it was.)
fire.played = begun => { if (!begun) repaint(); };
/** The cover of the live map (with no layer shown), its plants scorched on fresh scars. */
export const vegetation = new Vegetation(fire, trailBook, blowBook);
/** The animals' sprites on the card, and the animals over the map (the takers of the core's frames) that the sprite layer draws them as. */
export const animals = new AnimalStore(() => map.wake());
export const walkSource = new WalkSource(chases, trailBook, animalView, new WayIndex(cell => treks.cells.middle(cell)), animals, () => page.land, () => vegetation.cover()?.field ?? null, () => holds.hasReason('stroke'));
/** The signs of the herds the card draws over the map (badges, rings: signs.ts), and the herds and trails marked by hand (herd-set.ts). */
export const signs = new Signs(() => map.wake(), () => map.restStepMs);
/** The treks and the paths, white lines over the map (lines.ts). */
export const lines = new Lines(animalView, () => map.wake());
/** The treks of fast play (treks.ts): their lines are put in the lines' layer, their riders are rows of the signs. */
export const treks = new Treks(walked => lines.put('treks', walked), legs => signs.ride(legs), () => map.wake());
/** The paths inside the squares are built by the trails' book (trail-book.ts) and put in the same layer; the layer tells how far they are built. */
trailBook.sight = () => lines.sight();
trailBook.resting = () => !map.handBusy();
trailBook.put = paths => lines.put('paths', paths);
export const herdSet = new HerdSet(signs, lines, () => animalView.fast, nowS => walkSource.walk(nowS));
signs.poll = () => herdSet.check();
export const flames = new Flames(fire, gpu => floodLive.arrivals(gpu));
/** A flood's course in the core (waves that come ashore, a storm) and the water it draws on the live layer. */
export const course = new FloodCourse(() => page.live?.course ?? null, () => map.wake());
export const floodLive = new FloodLive(course, () => vegetation.cover());
export const logLive = new LogLive(course);
/** The bodies of the takers that god mode killed. */
export const slainSource = new SlainSource(walkSource, fire);
map.layer = vegetation;
/** The bodies over the map, living and dead, in one layer. */
export const sprites = new SpriteLayer([walkSource, new ChaseSource(walkSource), slainSource], PHONE.matches, walkSource, animals);
export const interactions = new AnimalInteractions(() => walkSource.wakes.events, () => walkSource.interactionLaws());
/** The effects of the god tools, layers of the live layer: what stands on the ground under the clouds and smoke, what is
 * in the air over them. Each reads the events of the strokes (events.ts) for what to show, and is whole where god mode is
 * closed. */
const airGround = new AirGround((rect, n) => map.groundWindow(rect, n));
const squareM = () => page.world?.meta.cell_m ?? 1;
/** The events of the live world (none without one), at `nowMs` as seconds. */
const shown = <T>(of: (nowS: number) => T | null) => (nowMs: number): T | null => (page.live !== null ? of(nowMs / 1000) : null);
const coming = (...kinds: ToolEventKind[]) => (nowMs: number) => page.live !== null && events.seen.toCome(nowMs / 1000, kinds);
const meteors = new MeteorLayer((nowMs, viewM) => shown(s => meteorSpec(events.seen, s, viewM, squareM()))(nowMs), coming('rock', 'impact'), airGround);
const storms = new StormLayer(shown(s => stormSpec(events.seen, s, squareM())), coming('cell', 'bolt'), airGround);
const waves = new WaveLayer(shown(s => waveSpec(events.seen, s, squareM())), coming('front'), () => seaMask(), airGround);
/** The shadow of a blow not yet struck is god mode's aim, while its panel is open. */
const blows = new BlowLayer(nowMs => shown(s => blowSpec(events.seen, s, squareM(), godOn() ? god.aim(nowMs) : null))(nowMs), coming('boot', 'gust', 'clods'));
const brushFire = new BrushFireLayer(nowMs => (page.live !== null ? events.fire(nowMs) : null), gpu => floodLive.arrivals(gpu));
map.live.layers = [floodLive, logLive, sprites, interactions, flames, storms, meteors, waves, blows, brushFire, lines, signs];
map.live.paintLayers = [floodLive, logLive, interactions, sprites, flames, storms, meteors, waves, blows, brushFire, lines, signs];
map.live.phone = () => PHONE.matches;
export const front = new FireFront(fire, () => page.world);
/** The sea's squares of the world open now (the waves' shore). */
const seaMasks = new SeaMasks();
const seaMask = (): SeaMask | null => (page.world ? seaMasks.of(page.world, page.frame) : null);
/** The effects' layers a tool of run `run` may call on: what its programs are made from. A meteor in liquid raises waves, waves
 * come ashore in a flood's course, and a course carries logs; a fire held on the ground is the brush's too. */
function layersOf(run: Run): { warm(gpu: Gpu): void }[] {
  switch (run.kind) {
    case 'shower': return [meteors, waves, logLive];
    case 'waves': return [waves, logLive];
    case 'blow': return [blows];
    case 'held': return run.storm ? [storms, logLive] : run.settlesLit ? [brushFire] : [];
    default: return [];
  }
}
const godPage: GodPage = {
  holdBox: $('god-hold'), panel: $('god-panel'), redraw: () => map.redraw(), squareM: () => page.world?.meta.cell_m ?? 1,
  sampleM: () => { const m = page.world?.meta; return m?.samples ? (m.cell_m * m.w) / m.samples.across : 0; },
  toolOn: () => applyGear(), held: on => (on ? holds.add('stroke', performance.now()) : holds.drop('stroke')), close: () => setGod(false), burnt: (b, strike, lit, hot) => front.burnt(b, strike, lit, hot),
  slain: (records, stroke) => slainSource.slain(records, stroke), struck: (at, craterM) => slainSource.struck(at, craterM), undid: stroke => { slainSource.undo(stroke); blowBook.undo(stroke); },
  waveReply: (stroke, ms, status) => debug.event('wave-reply', { stroke, ms: Math.round(ms), status }),
  warmTool: run => {
    if (page.drawing) for (const l of layersOf(run)) l.warm(page.drawing);
    // (A swipe asks which trees it takes: the card takes seconds to make that program.)
    if (run.kind === 'blow' && run.gesture === 'swipe') map.warmTrees();
  },
  wake: () => map.wake(), told: line => showResult($('result'), line), hush: () => sound.hush(),
  heard: cue => { const m = page.world?.meta, at = heardAt(cue.at, map.shown(), m?.cell_m ?? 1, m?.globe ? m.w : 0); sound.strike(cue.kind, cue.strength * at.level, at.pan); },
  wind: at => windAt(page.world, page.frame, at),
  aim: () => (PHONE.matches && page.world ? map.sightAt() : null), course, blow: blowPorts(walkSource, slainSource, shape => map.treesIn(shape), (stroke, mark, contactS) => blowBook.name(stroke, mark, page.world?.meta.cell_m ?? 1, 1000 * contactS)),
  ground: () => [page.live?.version ?? 0, page.land?.told ?? 0], burning: () => fire.playing(),
  stroked: (began, at, tool, radiusM) => debug.event(began ? 'stroke-start' : 'stroke-end', { sq: at.map(v => Math.round(v * 100) / 100), tool, radius_m: radiusM }),
  landAt: at => { const m = seaMask(); return m !== null && at[0] >= 0 && at[1] >= 0 && at[0] < m.w && at[1] < m.h && !m.sea[Math.floor(at[1]) * m.w + Math.floor(at[0])]; },
};
/** What goes on in the world after the player's hand (events.ts), and god mode, the hand (god.ts). */
export const events = new WorldEvents(godPage, () => page.live);
export const god = new God(godPage, () => page.live, godClasses(() => page.live?.kinds ?? []), events);
god.listen($<HTMLCanvasElement>('cv'));
const mapBox = $('map');
/** The flash of a blast over the map (the Jolt's, jolt.ts). */
const flash = mapBox.appendChild(Object.assign(document.createElement('div'), { className: 'flash' }));
flash.style.display = 'none';
map.shake = () => (page.live !== null ? events.shake() : [0, 0]);
map.overlay = pageOverlay({ slots, god, events, flash, live: () => page.live !== null, godShown: () => page.live !== null && godOn() });
map.paint = {
  on: () => godOn() && god.toolOn(), how: type => (godOn() ? god.how(type) : 'pan'),
  start: (x, y, lift, ms) => page.live !== null && godOn() && god.start(x, y, lift, ms), move: (x, y, ms) => god.move(x, y, ms), end: ms => god.end(ms), cancel: () => god.cancel(),
};
map.ready.then(g => { page.drawing = g; if (!g) fail('This browser has no WebGL2, so the map cannot be drawn.'); });
slots.listen($<HTMLCanvasElement>('cv'), () => inspect());
export const inspector = new Inspector($('inspect-card'), $('inspect'), $('texture'), map, slots);
export const numbers = new Numbers($('meta'), $('state'), $('cost'), $('costs'), () => showStats(page.live?.stats ?? null));
/** The layers' tiles in the Layers panel. */
export const layerTiles = new LayerTiles($('layers'), n => setLayer(page.layer === n ? null : n));
export const charts = new Charts($('charts'), year => page.world && setFrame(nearestFrame(page.world.meta, year)));
/** The loading screen, over the page till the map first stands whole. */
export const boot = new Boot($('boot'), () => {
  const error = page.land && detailFailure();
  if (error) return fail(`Could not load terrain textures (${error}). Reload the page to try again.`);
  bootWatch.watch({ world: page.world, drawing: page.drawing, land: page.land, growing: page.growing, referenceYear: page.referenceYear });
});
export const bootWatch = new BootWatch(boot, map);
export const panels = new Panels($('cv'), p => {
  if (p === $('panel-map') && page.world) layerTiles.draw(page.world, page.frame, wetOf(page.world, page.frame).sea);
  if (p === $('panel-world')) drawExplore();
});

/** The route uses the same map and camera as the other Explore places. */
export const exploreRoute = new ExploreRoute(() => page.world, () => page.live?.version ?? 0, (x, y, mpp) => {
  const m = page.world?.meta;
  if (m) map.lookAt([x, y], m.cell_m / mpp, mapBox.clientWidth / 2, mapBox.clientHeight / 2);
}, () => map.fit(), (x, y) => map.lookAt([x, y], map.view().s, mapBox.clientWidth / 2, mapBox.clientHeight / 2),
  at => page.land?.tiles.channelCourse(at) ?? Promise.resolve(null));

/** Find places only when the World panel opens, from the latest live table. */
function drawExplore(): void {
  const box = $('explore'), list = $('explore-places'), world = page.world, table = page.live?.cells;
  list.replaceChildren(); box.hidden = true;
  if (!world?.meta.tiles || !table?.len) return;
  const { cell_m } = world.meta;
  const places = explorePlaces(world.meta, table, wetOf(world, page.frame), vegetation.cover()?.field ?? null);
  if (page.live?.forkPlace) {
    const [x, y, width] = page.live.forkPlace;
    places.push({ label: 'Braided river', icon: 'rivers', x, y, width });
  }
  const names = page.live?.kinds.map(k => k.name) ?? [];
  const savedMix = names.includes('hardy small light-eaters') && names.includes('hardy evergreen light-eaters of wet ground');
  const route = matchingRoute(world.meta, page.saved ? { coldRoster: savedMix } : page.worldAsked);
  if (route) {
    const button = document.createElement('button');
    button.type = 'button'; button.innerHTML = iconSvg('mountains'); button.append(`${route.name} route`);
    button.addEventListener('click', () => {
      panels.close(); if (page.layer) setLayer(null); exploreRoute.open(world, route);
    });
    list.append(button);
  }
  for (const place of places) {
    const button = document.createElement('button');
    button.type = 'button'; button.innerHTML = iconSvg(place.icon); button.append(place.label);
    button.addEventListener('click', () => {
      exploreRoute.close(); panels.close(); if (page.layer) setLayer(null);
      const side = Math.min(mapBox.clientWidth, mapBox.clientHeight);
      map.lookAt([place.x, place.y], cell_m * side / place.width, mapBox.clientWidth / 2, mapBox.clientHeight / 2);
    });
    list.append(button);
  }
  box.hidden = list.childElementCount === 0;
}
/** The share of the view the places the Animals panel flies to may span. */
const PLACES_SPAN = 0.8;
/** The Animals panel: it flies the map to a herd or what a button found, in the middle of the part of the map the controls leave free,
 * and stays with it. Of two places (a hunter and its prey) the first is kept in that part, the view's lag behind it at its fastest counted. */
export const animalsPanel = new AnimalsPanel($('panel-animals'), herdSet, walkSource, (where, wide, leastPerM = 0, fastMs = 0) => {
  if (!page.world || !where()) return;
  const cellM = page.world.meta.cell_m, free = map.freePart();
  const perM = Math.min(Math.max(Math.min(free.w, free.h) * FIND_SHARE / wide, leastPerM), MOST_PX_PER_M);
  const half = (span: number) => Math.max(PLACES_SPAN * span / 2 / perM - fastMs * FOLLOW_MS / 1000, 0), room: [number, number] = [half(free.w), half(free.h)];
  map.lookAt(() => {
    const points = where();
    if (!points) return null;
    const [x, y] = framed(points, room);
    return [x / cellM, y / cellM];
  }, cellM * perM, free.x + free.w / 2, free.y + free.h / 2);
}, () => map.redraw(), () => gear.set(0));
map.tapped = (x, y) => {
  const tap = map.live.tapAt(x, y), herd = tap?.kind === 'sign' ? signs.herdOf(tap.id) : null;
  if (herd) animalsPanel.lookAtHerd(herd);
  return tap !== null;
};
animalsPanel.centre = () => { const [x, y] = map.sightAt(), m = page.world?.meta.cell_m ?? 1; return [x * m, y * m]; };
/** The gear the player set, on the bar's middle button (gear.ts), and the reasons the world holds (gear-hold.ts). */
export const gear = new Gear($('gear'), () => applyGear());
export const holds = new WorldHold();
holds.changed = holdChanged;
course.onHold = on => (on ? holds.add('course', performance.now()) : holds.drop('course'));
