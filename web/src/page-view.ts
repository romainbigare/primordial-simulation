// What the page shows of the world open: the frame and the layer drawn, the map redrawn for them, the numbers, the
// inspector and the messages.
import { BOOK, timed } from './cost';
import { YEAR_MONTHS, fmt, fmtYear, unitText } from './data';
import { GROUND_LAYERS, type Wet, mapFields, rampFor, rampCss, wetOf } from './earth';
import { MapLook } from './field-window';
import type { Stats } from './live';
import { textureLegend } from './soil';
import { layerLabel } from './inspect';
import { between } from './between';
import { seasonOf, worldSeconds } from './world-view';
import { $, pageState as page } from './page-state';
import { animalView, animalsPanel, blowBook, boot, charts, debug, fire, front, gear, herdSet, holds, inspector, layerTiles, map, numbers, panels, treks, vegetation, walkSource } from './page-parts';
import { readMarks } from './blow-book';
import { SlotTable, readTakers } from './herds';
import { GEARS, GEAR_FAST } from './gear-law';
import { NO_WAYS } from './ways';
import { effectiveGear, syncGear } from './page-play';
import { part, type Steps } from './month-stage';
import type { FrameCover } from './vegetation';

/** The layers of the soil's grain, shown with the texture classes' legend (soil.ts). */
const GRAIN_LAYERS = ['coarse', 'fine'];

/** Show the numbers of the open world and the frame in the World panel (`s`: the live world's, none for a tape). */
export function showStats(s: Stats | null): void {
  const m = page.world?.meta;
  numbers.show(s, m ? { meta: m, year: m.frames[page.frame].year, ...runWords(), land: page.land, drawing: page.drawing, depth: map.depthShown() } : null);
}

/** Whether the world runs and what the World panel says of it: a live world's gear, or why it holds; a tape plays or pauses. */
function runWords(): { running: boolean; state: string; gear: string } {
  if (!page.live) return { running: page.playing, state: page.playing ? 'Playing' : 'Paused', gear: '' };
  const g = GEARS[effectiveGear()].name;
  return holds.has() ? { running: false, state: holds.hasReason('arrival') ? 'Ready to explore' : 'Held while a tool works', gear: g } : { running: true, state: `Running at ${g}`, gear: g };
}

/** The ground in view is made again at once from the samples built anew, where the world holds or runs at real time (at the
 * gears above it, at most each `REBUILD_EVERY_MS` of ground-build.ts). */
export const groundNow = (): boolean => holds.has() || effectiveGear() === 0;

/** The inspector shows the squares under the pointer and picked in the frame shown. */
export function inspect(): void { inspector.show(page.world, page.frame); }

export const say = (t: string) => { $('msg').textContent = t; $('msg').hidden = !t; };
/** Say what went wrong, with the loading screen lifted at once so it is read. */
export const fail = (t: string) => { say(t); boot.end(true); };

export function setFrame(f: number): void {
  const w = page.world;
  if (!w) return;
  page.frame = Math.min(Math.max(f, 0), w.meta.frames.length - 1);
  const y = w.meta.frames[page.frame].year;
  $<HTMLInputElement>('tl').value = String(page.frame);
  $('year').innerHTML = `<b>Year ${fmtYear(Math.floor(y))}</b><small>month ${Math.floor((y - Math.floor(y)) * YEAR_MONTHS) + 1}</small>`;
  document.body.dataset.year = String(y);
  if (!page.live) { charts.setYear(y); showStats(null); between.arrive(worldSeconds(w, page.frame), 0, false, seasonOf(w, page.frame), !(page.playing && gear.value === GEAR_FAST)); }
  repaint();
}

/** Draw frame `page.frame` in the view shown: the cover of a live month is made in steps (`map.showMonth`), and the month is published whole, the land and the things with it (`publish`). */
export function repaint(): void {
  map.showMonth(monthSteps(), !!page.world && !!page.land && !!page.live);
}

/** The steps that make the land's table and the cover of the frame shown, returning what publishes the frame. */
function* monthSteps(): Steps {
  const w = page.world, live = page.live, land = page.land, layer = page.layer;
  if (!w) return () => undefined;
  const f = page.frame, look = mapLook(), wet = wetOf(w, f);
  const table = land && live ? yield* land.steps(w, live.cells!, wet, look) : null;
  const cover = (layer || !live || !fire.playing()) ? yield* vegetation.steps(!layer && live ? w : null, live?.cells ?? null) : undefined;
  const slots = yield* part(BOOK.stepParts.takers, walkSource.steps(!layer && live ? w : null, live?.takers ?? null, live?.ways ?? NO_WAYS));
  return () => publish(f, look, wet, table, cover, slots);
}

/** Publish the frame `f` seen as `look` over the wet squares `wet`: the map's fields and look, the land (`table`: its table made, where there is a live map), the cover made (`cover`: undefined where fire plays, which leaves the cover as it was), the animals' slots made (`slots`), the things and the inspector; the map's classes come back from the GPU for the inspector. */
function publish(f: number, look: MapLook, wet: Wet, table: ((discharge: Uint16Array | null) => void) | null, cover: FrameCover | undefined, slots: SlotTable | null): void {
  const w = page.world, live = page.live, land = page.land, layer = page.layer;
  if (!w) return;
  // (The map's squares are made only once drawn: the live map draws them for its classes alone.)
  map.setMap(() => mapFields(w, f, wet));
  if (land && live && table) timed(BOOK.month.land, () => { table(live.takeDischarge()); land.plumesIn(live.plumes); land.floodIn(live.flood); });
  if (land && live) timed(BOOK.month.tiles, () => { land.tiles.forks(live.forks); land.tiles.rebuild(live.takeRelief(), groundNow()); });
  blowBook.set(!layer && live ? readMarks(live.marks) : [], w.meta.cell_m);
  if (cover) timed(BOOK.month.cover, () => vegetation.set(cover));
  // (What an edit changed, told now that the tables are read: the map draws those places again.)
  if (land && live?.cells) page.edits.tell(live.cells, w.meta.w, w.meta.h, cover !== undefined, (box, rows, fadeMs) => map.swept(box, rows, fadeMs));
  timed(BOOK.month.creatures, () => walkSource.set(!layer && live ? w : null, live?.takers ?? null, live?.ways ?? NO_WAYS, slots));
  timed(BOOK.month.herds, () => { const herdCells = herdSet.set(!layer && live ? w : null, live?.takers ?? null, land?.tiles ?? null, wet.wet); if (herdCells) animalsPanel.set(w, herdCells); });
  timed(BOOK.month.treks, () => {
    if (!layer && live?.takers) treks.set(w, { w: w.meta.w, h: w.meta.h, cellM: w.meta.cell_m }, readTakers(live.takers), land?.tiles ?? null, wet.wet, animalView.fast, between.now().ms);
    else treks.clear();
  });
  fire.set(land && live ? w : null);
  if (land && live) front.shown(w);
  map.setLook(look);
  inspector.painted();
  inspect();
  if (panels.isOpen($('panel-map'))) layerTiles.draw(w, f, wet.sea);
}

/** What the map draws: the Earth view, or a layer over it. */
function mapLook(): MapLook {
  const layer = page.layer;
  return { mode: layer ? 'layer' : 'earth', layer: layer ?? '', ramp: layer ? rampFor(layer) : [], ground: GROUND_LAYERS.get(layer ?? '') ?? 0 };
}

export function setLayer(n: string | null): void {
  page.layer = n;
  const r = $('ramp'); r.hidden = !n;
  $('texture').hidden = !GRAIN_LAYERS.includes(n ?? '');
  $('texture').innerHTML = GRAIN_LAYERS.includes(n ?? '') ? textureLegend(null) : '';
  if (n && page.world) {
    const w = page.world, l = w.meta.layers[w.index.get(n)!], lut = w.lut[w.index.get(n)!];
    $('rampname').textContent = layerLabel(n);
    $('rampbar').style.background = rampCss(rampFor(n));
    [0, 128, 255].forEach((b, k) => ($('ramp').querySelectorAll('.lbl span')[k].textContent = fmt(lut[b])));
    $('rampunit').textContent = [unitText(l.unit), l.scale === 'log' ? 'log scale' : ''].filter(t => t).join(', ');
  }
  syncUi(); repaint();
  debug.event('layer', { layer: n });
}

export function syncUi(): void {
  layerTiles.mark(page.layer);
  showStats(page.live?.stats ?? null);
  $('play').classList.toggle('playing', page.playing);
  $('play').setAttribute('aria-label', page.playing ? 'Pause' : 'Play');
  syncGear();
}
