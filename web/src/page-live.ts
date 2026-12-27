// The world open: a tape or a saved world read in, or the live world made and run by the core in its worker, with the
// ground's tiles and the slots of cover of the view asked for as it moves.
import { World, parse, gunzip, YEAR_MONTHS, fetchBytes } from './data';
import { coastYear } from './coast-date';
import { schedule } from './schedule';
import { View } from './map';
import { Live } from './live';
import { GroundTiles, GroundOf } from './ground';
import { Land } from './land';
import { THINGS_PX } from './slots';
import { PHONE } from './panels';
import { setTimeline } from './timeline';
import { worldPicture } from './pictures';
import { fillForm, readForm, referenceYearAsked } from './world-form';
import { BOOT_MS, bootBytes } from './boot-watch';
import { landBox, seasonOf, worldSeconds } from './world-view';
import { saveFile } from './save-file';
import { between } from './between';
import { movedRect, squaresUnder } from './change-reach';
import { scene } from './scene-clock';
import { $, pageState as page } from './page-state';
import { blowBook, boot, charts, course, debug, events, exploreRoute, fire, flames, floodLive, logLive, front, gear, god, holds, inspector, layerTiles, map, slainSource, slots, trailBook, vegetation, walkSource } from './page-parts';
import { fail, say, setFrame, setLayer, showStats, syncUi } from './page-view';
import { applyGear, effectiveGear, forgetGear, growFrame, setGod } from './page-play';
import { FRAME_CARD_SHARE, MONTH_MS } from './gear-law';

/** Time the view rests before the worker is asked for the things of the window in view, ms. */
const ASK_MS = 150;
/** The time the places a flood's course was laid in fade in over at real speed, ms (shorter at the faster gears: the
 * scene's speed divides it): a few seconds, as a month's fade. */
const LAID_FADE_MS = 3000;
/** The window of the slots of cover last asked for, and the timer that asks for it once the view rests. */
let thingsKey = '', viewTimer = 0;
/** Whether a banded world was made in this session: the first one makes the planet's air too, which takes a while. */
let banded = false;
/** Identifies the current request so a replaced world cannot deliver a late arrival. */
let referenceSerial = 0;

/** Open the tape `buf` (a gzip of an `.ewf` file). */
export async function load(buf: ArrayBuffer): Promise<void> {
  let next: World;
  try {
    next = parse(await gunzip(buf));
  } catch (e) { return fail(String(e instanceof Error ? e.message : e)); }
  boot.at('read', 1);
  referenceSerial++; page.referenceYear = null; page.growing = false;
  $<HTMLInputElement>('reference-year').checked = false;
  $('reference-grow').hidden = $('reference-arrival').hidden = true;
  exploreRoute.close(); page.live?.stop(); page.live = null;
  page.land = vegetation.land = flames.land = floodLive.land = logLive.land = null; map.setLand(null);
  page.world = next;
  setMode(false);
  setup(next);
  debug.newWorld();
}

/** The live world or a tape: what only one of them has is shown, and the gear starts at real time. */
function setMode(isLive: boolean): void {
  document.querySelectorAll<HTMLElement>('.live-only').forEach(el => (el.hidden = !isLive));
  document.querySelectorAll<HTMLElement>('.tape-only').forEach(el => (el.hidden = isLive));
  if (!isLive) setGod(false);
  gear.reset();
}

function setup(w: World): void {
  trailBook.clearHistory();
  const m = w.meta;
  say('');
  // A live world runs at once at its gear. A new one grows behind the loading screen at full speed for its first `GROW_YEARS`
  // (`growFrame`; the loading screen's lifting ends it too, and at once on a failure, `fail`), then goes to the gear, real time.
  page.playing = false; page.layer = null;
  if (page.live && !page.saved && (boot.up || page.referenceYear !== null)) {
    const l = page.live;
    page.growing = true;
    if (boot.up) boot.lifted.then(() => { if (page.live !== l || !page.growing || page.referenceYear !== null) return; page.growing = false; applyGear(); });
  }
  forgetGear(); applyGear();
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
  between.arrive(worldSeconds(w, 0), 0, false, seasonOf(w, 0));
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
  const l = page.live = new Live($('worker-src').textContent ?? '', $('pool-src').textContent ?? '', wasm, {
    ready: () => (from ? openSaved(from) : newWorld()),
    referenceArrived: (id, cancelled) => {
      if (page.live !== l || id !== referenceSerial || page.referenceYear === null) return;
      page.referenceYear = null; page.growing = false; holds.add(coastYear === null ? 'arrival' : 'look', performance.now());
      $('reference-grow').hidden = true; $('reference-arrival-label').textContent = cancelled ? 'Stopped early' : 'Ready to explore';
      if (coastYear === null) { $('reference-arrival').hidden = false; $('reference-play').focus(); }
      applyGear();
    },
    // The new world's job moves the loading screen's step of the land: the stages done of all (the planet's air its own).
    stage: (name, at, of) => { if (page.live === l) boot.at('land', at / of, name === 'air' ? 'and the air of the planet' : ''); },
    world: w => { exploreRoute.close(); holds.clear(); l.hold(holds.has()); gear.reset(); page.world = w; slainSource.clear(); blowBook.clear(); page.land = vegetation.land = flames.land = floodLive.land = logLive.land = landOf(w); if (page.land) page.land.tiles.courseChanged = () => exploreRoute.groundChanged(); course.forget(); map.setLand(page.land); thingsKey = ''; slots.set(null); god.leave(); events.reset(); setup(w); showStats(l.stats); debug.newWorld(); },
    things: data => { if (page.live === l && page.world) slots.set(data); },
    // The walk is made by cell: after the cells changed it is made again from the next list of takers.
    regridded: () => { if (page.live === l) walkSource.forget(); },
    frame: (stats, changed, edited, touched) => {
      if (page.live !== l) return;
      // A month's frame blends in over the last in the time to the next (one month at real time, else the time since the last
      // frame), after the blend under way is done (between.ts); an edit's frame is shown at once, and the places it changed (`touched`) are drawn again once the frame is published (ground-catchup.ts). Those of a flood's course laid fade in over
      // `LAID_FADE_MS` (the plants its sheet drowned die in; its water, on the live layer, does not fade).
      const apply = () => {
        const w = page.world;
        if (page.live !== l || !w) return;
        if (changed && !edited) fire.still();
        // (The core forgets the last stroke as the first month steps after it: no undo past it.)
        if (changed && !edited && !holds.has()) events.forgetUndo();
        debug.worldFrame(changed && !edited);
        // (A flood's course laid is an event of the world; all else an edit's frame changed is the hand's.)
        if (touched.length) map.noted(touched, !course.laid(), course.laid() ? LAID_FADE_MS / scene.rate : undefined);
        if (changed && edited) {
          between.edit(worldSeconds(w, 0), seasonOf(w, 0));
        } else if (changed) between.arrive(worldSeconds(w, 0), blendGap(), !page.growing && !document.hidden, seasonOf(w, 0));
        if (changed) setFrame(0);
        if (changed && page.growing) growFrame(w);
        if (edited) course.shown();
        groundBusy();
        showStats(stats);
      };
      if (changed && !edited) between.whenDone(apply); else apply();
    },
    brushed: r => { if (page.live === l) events.brushed(r); },
    settled: r => { if (page.live === l) events.settled(r); },
    undone: () => { if (page.live === l) { front.undone(); trailBook.clearHistory(); } },
    preview: (p, hand) => { if (page.live === l && page.land && page.world) {
      const [x, y, width, height] = p.window, m = page.world.meta, samples = page.land.samples;
      const dx = m.w * m.cell_m / samples.across, dy = m.h * m.cell_m / samples.down;
      // (An empty window: no sample moved, and no trail is over moved ground.)
      if (width && height) trailBook.clearHistory([x * dx, y * dy, (x + width) * dx, (y + height) * dy]);
      // (The plates over what moved otherwise than before are drawn aside and come in together: ground-catchup.ts.)
      for (const box of page.land.preview(p)) map.swept(squaresUnder(movedRect(box, dx, dy), m.cell_m, m.w, m.h), hand);
    } },
    relief: () => { if (page.live === l) { page.land?.tiles.forks(l.forks); page.land?.tiles.rebuild(l.takeRelief(), true); } },
    saved: (gz, year) => { if (page.live === l) (page.savesAsked.shift() ?? download)(gz, year); },
    error: text => { page.playing = false; page.growing = false; page.referenceYear = null; $('reference-grow').hidden = true; syncUi(); fail(text); },
  });
  boot.wait('start', BOOT_MS.start);
  l.policy = { held: () => holds.has() || page.growing, busy: () => map.handBusy(), every: () => (effectiveGear() > 0 ? map.screenMs / FRAME_CARD_SHARE : 0) };
  setMode(true);
  say('Making the world…');
}

/** The view's tiles of the ground are asked for at once; once the view rests, the worker is asked for its things. */
export function viewSoon(v: View): void {
  if (!page.live || !page.world) return;
  schedule.cancel(viewTimer);
  viewTimer = schedule.after(ASK_MS, () => thingsOf(v));
}

/** The live map of world `w`: its ground's tiles, made by a worker of their own from the world's seed and size, or from
 * the saved world it stands on. */
function landOf(w: World): Land | null {
  const m = w.meta, live = page.live;
  if (!page.coreWasm || !m.tiles || !m.laws || !m.samples || m.square_depth === undefined) return null;
  const parts = live?.takeGround() ?? null, ground: GroundOf = parts ? { parts } : { seed: m.seed, size: m.w, band: [m.lat_south, m.lat_north], shape: m.shape ?? 'One', coarseGround: m.coarse_ground ?? false };
  const tiles = new GroundTiles($('tiles-src').textContent ?? '', $('pool-src').textContent ?? '', page.coreWasm.slice(0), ground, { w: m.w, h: m.h, cell_m: m.cell_m, square_depth: m.square_depth }, m.samples, m.tiles, live?.version ?? 0, affected => {
    if (affected) map.groundChanged(affected);
    map.invalidate();
    page.land?.tell(page.live);
    groundBusy();
    if (page.live) showStats(page.live.stats);
  }, fail);
  return new Land(tiles, m.laws, m.samples, [m.lat_north, m.lat_south], live?.version ?? 0);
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
  referenceSerial++; page.referenceYear = coastYear ?? referenceYearAsked(); page.growing = false;
  // A fresh crossing grows from the seed even if the preceding comparison was held.
  if (coastYear !== null) holds.drop('look');
  $<HTMLInputElement>('reference-year').checked = false;
  $('reference-grow').hidden = page.referenceYear === null; $('reference-arrival').hidden = true;
  if (page.referenceYear !== null) {
    $('reference-progress').textContent = `Year 0 of ${page.referenceYear}`;
    const bar = $<HTMLProgressElement>('reference-progress-bar'); bar.value = 0; bar.max = page.referenceYear;
    $('reference-cancel').focus();
  }
  holds.drop('arrival'); exploreRoute.close();
  const { seed, size, band, shape, variety, weather, coldRoster, adaptive, coarseGround } = page.worldAsked = readForm();
  page.playing = false; page.saved = false;
  const air = band[0] < band[1] && !banded;
  say(air ? 'Making the world, and once the air of the planet around it (a few seconds)…' : 'Making the world…');
  boot.at('land', 0);
  banded ||= band[0] < band[1];
  page.live?.newWorld(seed, size, band, shape, variety, weather, coldRoster, adaptive, coarseGround, holds.has(), page.referenceYear, referenceSerial);
}

/** Stand the live world on the saved world `gz` (the gzip of a snapshot of `ew run`). */
export function openSaved(gz: ArrayBuffer): void {
  referenceSerial++; page.referenceYear = null; page.growing = false;
  $<HTMLInputElement>('reference-year').checked = false;
  $('reference-grow').hidden = $('reference-arrival').hidden = true;
  holds.drop('arrival'); exploreRoute.close();
  page.playing = false; page.saved = true;
  say('Opening the saved world…');
  boot.wait('open', BOOT_MS.open);
  page.live?.open(gz, holds.has());
}

/** Stop an optional reference grow at the end of its current month. */
export function stopReference(): void {
  if (page.referenceYear !== null) page.live?.stopReference(referenceSerial);
}
