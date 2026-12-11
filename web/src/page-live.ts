// The world open: a tape or a saved world read in, or the live world made and run by the core in its worker, with the
// ground's tiles and the slots of cover of the view asked for as it moves.
import { World, parse, gunzip, YEAR_MONTHS, fetchBytes } from './data';
import { schedule } from './schedule';
import { View } from './map';
import { Live } from './live';
import { GroundTiles, GroundOf } from './ground';
import { Land } from './land';
import { THINGS_PX } from './slots';
import { PHONE } from './panels';
import { setTimeline } from './timeline';
import { worldPicture } from './pictures';
import { fillForm, readForm } from './world-form';
import { BOOT_MS, bootBytes } from './boot-watch';
import { landBox, worldSeconds } from './world-view';
import { saveFile } from './save-file';
import { between } from './between';
import { scene } from './scene-clock';
import { $, pageState as page } from './page-state';
import { boot, bodies, charts, course, creatures, debug, fire, flames, floodLive, front, gear, god, herdMarks, holds, inspector, layerTiles, map, slots, vegetation } from './page-parts';
import { fail, say, setFrame, setLayer, showStats, syncUi } from './page-view';
import { MONTH_MS, applyGear, effectiveGear, forgetGear, growFrame, setGod } from './page-play';
import { FRAME_CARD_SHARE } from './gear-law';

/** Time the view rests before the worker is asked for the things of the window in view, ms. */
const ASK_MS = 150;
/** The time the frame a flood's course was laid in comes in over the last at real speed, ms (shorter at the faster gears: the
 * scene's speed divides it): a few seconds, as a month's fade. */
const LAID_FADE_MS = 3000;
/** The window of the slots of cover last asked for, and the timer that asks for it once the view rests. */
let thingsKey = '', viewTimer = 0;
/** Whether a banded world was made in this session: the first one makes the planet's air too, which takes a while. */
let banded = false;

/** Open the tape `buf` (a gzip of an `.ewf` file). */
export async function load(buf: ArrayBuffer): Promise<void> {
  let next: World;
  try {
    next = parse(await gunzip(buf));
  } catch (e) { return fail(String(e instanceof Error ? e.message : e)); }
  boot.at('read', 1);
  page.live?.stop(); page.live = null;
  page.land = vegetation.land = creatures.land = flames.land = floodLive.land = null; map.setLand(null);
  page.world = next;
  setMode(false);
  setup(next);
  debug.newWorld();
}

/** The live world or a tape: what only one of them has is shown, and the gears are its own. */
function setMode(isLive: boolean): void {
  document.querySelectorAll<HTMLElement>('.live-only').forEach(el => (el.hidden = !isLive));
  document.querySelectorAll<HTMLElement>('.tape-only').forEach(el => (el.hidden = isLive));
  if (!isLive) setGod(false);
  gear.setMode(isLive);
}

function setup(w: World): void {
  const m = w.meta;
  say('');
  // A live world runs at once at its gear. A new one grows behind the loading screen at full speed for its first `GROW_YEARS`
  // (`growFrame`; the loading screen's lifting ends it too, and at once on a failure, `fail`), then goes to the gear, real time.
  page.playing = false; page.layer = null;
  if (page.live && !page.saved && boot.up) {
    const l = page.live;
    page.growing = true;
    boot.lifted.then(() => { if (page.live !== l || !page.growing) return; page.growing = false; applyGear(); });
  }
  if (page.live) { forgetGear(); applyGear(); }
  if (boot.up) boot.world(w);
  inspector.newWorld(m.w * m.h);
  map.setWorld(m.w, m.h, m.cell_m, m.globe ? { north: m.lat_north, south: m.lat_south } : null);
  $('wseed').textContent = String(m.seed);
  worldPicture($<HTMLCanvasElement>('ball'), w);
  layerTiles.build(w, m.layers.map(l => l.name).filter(n => !/^ground_[rgb]$/.test(n)));
  map.setFill(PHONE.matches, landBox(w));
  const years = m.frames.map(f => f.year);
  if (!page.live) charts.set(m.series, m.series_units, years);
  setTimeline(m, setFrame);
  between.arrive(worldSeconds(w, 0), 0, false);
  setFrame(0); setLayer(null); syncUi();
}

/** The live world: the core's WebAssembly (ew.wasm, beside the page) in a worker; the saved world `from`, or a new one
 * of the seed, size and variety from the page. */
export async function startLive(from: ArrayBuffer | null): Promise<void> {
  // (Asked of the server each time, never from the browser's cache: a page of one build on the core of another reads
  // layers the core does not make, and draws nothing.)
  const wasm = await fetchBytes('ew.wasm', { cache: 'no-cache' }, bootBytes(boot, 'core'));
  page.coreWasm = wasm.slice(0);
  fillForm(new URLSearchParams(location.search));
  page.live?.stop();
  page.world = null; page.savesAsked = [];
  const l = page.live = new Live($('worker-src').textContent ?? '', wasm, {
    ready: () => (from ? openSaved(from) : newWorld()),
    world: w => { holds.clear(); l.hold(holds.has()); gear.setMode(true); page.world = w; bodies.clear(); page.land = vegetation.land = creatures.land = flames.land = floodLive.land = landOf(w); course.forget(); map.setLand(page.land); thingsKey = ''; slots.set(null); god.reset(); god.forgetUndo(); setup(w); page.land?.tiles.view(map.view()); showStats(l.stats); debug.newWorld(); },
    things: data => { if (page.live === l && page.world) slots.set(data); },
    frame: (stats, changed, edited) => {
      if (page.live !== l) return;
      // A month's frame blends in over the last in the time to the next (one month at real time, else the time since the last
      // frame), after the blend under way is done (between.ts); an edit's frame is shown at once, but that of a flood's course laid comes in
      // over `LAID_FADE_MS` as a month's does (the plants its sheet drowned die in; its water, on the live layer, does not
      // fade).
      const apply = () => {
        const w = page.world;
        if (page.live !== l || !w) return;
        if (changed && !edited) fire.still();
        // (The core forgets the last stroke as the first month steps after it: no undo past it.)
        if (changed && !edited && !holds.has()) god.forgetUndo();
        debug.worldFrame(changed && !edited);
        if (changed && edited && course.laid()) between.fadeIn(worldSeconds(w, 0), LAID_FADE_MS / scene.rate);
        else if (changed) between.arrive(worldSeconds(w, 0), blendGap(), !edited && !page.growing && !document.hidden);
        if (changed) setFrame(0);
        if (changed && page.growing) growFrame(w);
        if (edited) { map.showNow(); course.shown(); }
        front.frame(w);
        groundBusy();
        showStats(stats);
      };
      if (changed && !edited) between.whenDone(apply); else apply();
    },
    brushed: r => { if (page.live === l) god.brushed(r); },
    settled: r => { if (page.live === l) god.settled(r); },
    undone: () => { if (page.live === l) fire.undone(); },
    preview: p => { if (page.live === l && page.land) { page.land.preview(p); map.showNow(); } },
    relief: () => { if (page.live === l) page.land?.tiles.rebuild(l.takeRelief(), true); },
    saved: (gz, year) => { if (page.live === l) (page.savesAsked.shift() ?? download)(gz, year); },
    error: text => { page.playing = false; syncUi(); fail(text); },
  });
  boot.wait('start', BOOT_MS.start);
  // (While its first years grow behind the loading screen, the world does not wait for the map to draw its frames.)
  l.drawn = () => (page.growing ? Promise.resolve() : map.shown());
  l.policy = { held: () => holds.has() || page.growing, busy: () => map.handBusy(), every: () => (effectiveGear() > 0 ? map.fullMs / FRAME_CARD_SHARE : 0) };
  setMode(true);
  say('Making the world…');
}

/** The view's tiles of the ground are asked for at once; once the view rests, the worker is asked for its things. */
export function viewSoon(v: View): void {
  if (!page.live || !page.world) return;
  page.land?.tiles.view(v);
  schedule.cancel(viewTimer);
  viewTimer = schedule.after(ASK_MS, () => thingsOf(v));
}

/** The live map of world `w`: its ground's tiles, made by a worker of their own from the world's seed and size, or from
 * the saved world it stands on. */
function landOf(w: World): Land | null {
  const m = w.meta, live = page.live;
  if (!page.coreWasm || !m.tiles || !m.laws || !m.samples || m.square_depth === undefined) return null;
  const parts = live?.takeGround() ?? null, ground: GroundOf = parts ? { parts } : { seed: m.seed, size: m.w, band: [m.lat_south, m.lat_north], drawn: m.shape === 'Drawn' };
  const tiles = new GroundTiles($('tiles-src').textContent ?? '', page.coreWasm.slice(0), ground, { w: m.w, h: m.h, cell_m: m.cell_m, square_depth: m.square_depth }, m.tiles, live?.version ?? 0, shown => {
    if (shown) map.invalidate();
    herdMarks.retile(() => map.redraw());
    page.land?.tell(page.live);
    groundBusy();
    if (page.live) showStats(page.live.stats);
  }, fail);
  return new Land(tiles, m.laws, m.samples, live?.version ?? 0);
}

/** The time a frame blends over, ms, at the gear: a month at real time; a held world's frame at once; else as long as since
 * the last frame came (between.ts). */
const blendGap = (): number => (holds.has() ? 0 : effectiveGear() === 0 ? MONTH_MS : Infinity);

/** While the world is held, its ground in view is being made again from samples built anew. */
function groundBusy(): void {
  $('busy').hidden = !(page.live && page.land && holds.has() && page.live.version !== page.land.told);
}

/** From `THINGS_PX` pixels a square on, the core is asked for the slots of cover of the window in view. */
function thingsOf(v: View): void {
  const at: [number, number, number, number] | null = v.s >= THINGS_PX && v.w > 0 && v.h > 0 ? [v.x, v.y, v.w, v.h] : null;
  const key = JSON.stringify(at);
  if (!page.live || key === thingsKey) return;
  thingsKey = key;
  if (!at) slots.set(null);
  page.live.things(at);
}

/** Hand the viewer the live world saved (`gz`, a snapshot file of `ew run`) of year `year` to keep, named as `ew run`
 * names its snapshots (`snap_YYYYY_MM.bin.gz`). */
export function download(gz: Uint8Array<ArrayBuffer>, year: number): void {
  const months = Math.floor(year * YEAR_MONTHS + 1e-6), name = `snap_${String(Math.floor(months / YEAR_MONTHS)).padStart(5, '0')}_${String(months % YEAR_MONTHS).padStart(2, '0')}.bin.gz`;
  void saveFile(name, new Blob([gz], { type: 'application/gzip' }));
}

/** Make a new live world of the form's settings. */
export function newWorld(): void {
  const { seed, size, band, drawn, variety, soft } = page.worldAsked = readForm();
  page.playing = false; page.saved = false;
  const air = band[0] < band[1] && !banded;
  say(air ? 'Making the world, and once the air of the planet around it (a few seconds)…' : 'Making the world…');
  boot.wait('land', air ? BOOT_MS.air : BOOT_MS.land, air ? 'and the air of the planet' : '');
  banded ||= band[0] < band[1];
  page.live?.newWorld(seed, size, band, drawn, variety, soft);
}

/** Stand the live world on the saved world `gz` (the gzip of a snapshot of `ew run`). */
export function openSaved(gz: ArrayBuffer): void {
  page.playing = false; page.saved = true;
  say('Opening the saved world…');
  boot.wait('open', BOOT_MS.open);
  page.live?.open(gz);
}
