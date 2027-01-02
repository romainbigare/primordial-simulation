// Putting the plates on the screen: the cells of the plates kept (and, while a refresh fades in, of the plates it shows) composed from the plates' arrays in two instanced draws (plate-compose.ts), the live layer drawn over them with the
// trees' depth the plates hold, so what stands in front of an animal hides it.
import type { RidgeView } from './map-surface';
import { coastMode } from './coast-mode';
import type { HeldGpu } from './gpu';
import { BOOK, inFrame, spend } from './cost';
import { between } from './between';
import { openSea } from './field-window';
import { areaOf, cellRect, choose, cover } from './plate-choice';
import type { Screen } from './plate-choice';
import { type Field, contributingSlots, drawCells, fieldReads, levelAt } from './plate-focus';
import type { Composition, Current, Surface } from './plate-compose';
import { detailReady, groundDetail } from './detail';
import type { Grid, PlateAt } from './plate-grid';
import type { MapState } from './map-state';
import { freshSlot, screenPage } from './map-plan';
import { behind } from './map-version';
import { sharedSlot, strays } from './map-season';
import { placeKey } from './plate-store';

/** The two images of a season fade draw from matching resident depths, even where
 * the camera has moved beyond the original overlap. */
export function shownSlots(st: MapState, g: Grid, incoming = false): (p: PlateAt) => number | null {
  const kept = (p: PlateAt) => st.store.best(p);
  if (!st.versions.fading()) return kept;
  // (A version of places lays its plates over the ones kept, which stand where it drew none.)
  if (st.versions.pending!.boxes) return incoming ? p => st.store.aside(p) ?? kept(p) : kept;
  const fresh = (p: PlateAt) => freshSlot(st, g, p);
  return incoming ? sharedSlot(fresh, kept) : sharedSlot(kept, fresh);
}

/** Move the focus field one step toward the plates held, at the camera now, and say which plates it can read (`st.spared`, the plates eviction spares for the version shown). The screen is composed again where it changed or still moves. */
export function focusStep(st: MapState, g: Grid, sc: Screen, now: number): void {
  const best = shownSlots(st, g);
  if (st.sharp.step(g, sc, choose(g, sc, best), best, now) || st.sharp.moving()) st.dirty = true;
  st.spared.clear();
  if (st.sharp.field) for (const s of fieldReads(g, st.sharp.field, best)) st.spared.add(placeKey(s.at!));
}

/** The least level the middle of a cell of the field shows: the screen at its softest. */
function least(field: Field): number { return Math.min(...field.cells.map(c => levelAt(field, c, 0.5, 0.5))); }

/** The cells of the field as `slotOf` names the plates: each with its chain, the plates shown at the frame (the least recently used plate goes first). Null before the field has one. */
export function shownOf(st: MapState, g: Grid, slotOf: (p: PlateAt) => number | null): Composition | null {
  const field = st.sharp.field;
  if (!field) return null;
  const cells = drawCells(g, field, slotOf);
  for (const c of cells) for (const l of c.chain) if (l.slot >= 0) st.arrays?.touch(l.slot, st.frames);
  return { cells, field };
}

/** What the screen shows, in the area of the screen no source reaches and the area by levels soft: of the plates kept. */
export function screenCover(st: MapState, g: Grid, sc: Screen): { uncoveredPx: number; softPx: number[] } {
  return cover(g, sc, st.versions.shown ? choose(g, sc, p => st.store.best(p)) : []);
}

/** Terrain detail follows the version being drawn, including during a change to a thematic layer. */
export function surfaceOf(st: MapState, gpu: HeldGpu, version: { land: number; look: string }): Surface | null {
  return st.land && version.look.startsWith('earth,') && detailReady()
    ? { ...st.land.surface(gpu, version.land), detail: groundDetail(gpu) } : null;
}

/** Fixed water phase and exposure for the coastal diagnostic. */
const FROZEN_WATER_TIME_S = 0, FROZEN_WATER_STEP_S = 1 / 60;

/** Read the current field directly on the screen. The flow is stored on the same
 * links as the colour, so neither scrolling nor a fade can leave a plate one tick behind. */
export function currentOf(st: MapState): Current | null {
  const arrays = st.arrays, data = arrays?.current;
  if (!arrays || !data || st.look.mode !== 'earth') return null;
  return { ...data, skipLight: coastMode === 'light', time: coastMode === 'frozen' ? FROZEN_WATER_TIME_S : between.now().realS,
    step: coastMode === 'frozen' ? FROZEN_WATER_STEP_S : 1 / st.beat.pace.fpsAt(st.cellM / st.cam.s), layer: slot => arrays.water(slot) };
}

/** Compose the screen `sc` from the plates of the version shown, over the open sea; while the version pending fades in, then the plates it names (those drawn aside and the kept it does not draw again) over them by the share the fade has
 * come to, at the same levels (one field: the pending version holds the places the field reads), so each pixel is the blend of exactly the two versions. The live layer draws over this picture as the camera stands now. When it needs tree depth,
 * it reads the version with the larger share. Nothing is composed before the first version is whole. */
export function composeScreen(st: MapState, gpu: HeldGpu, g: Grid, sc: Screen): void {
  const { versions, compose, arrays, store } = st, now = performance.now();
  const shown = versions.shown, pending = versions.pending;
  if (!shown || !arrays || !compose) return;
  const best = shownSlots(st, g), incoming = versions.fading() ? shownSlots(st, g, true) : null;
  const kept = inFrame('compose cells', () => shownOf(st, g, best));
  if (!kept) return;
  inFrame('compose warm', () => gpu.warmCanvas());
  const mesh = st.terrain.mesh(st, st.cam);
  const view = mesh ? st.terrain.view(gpu, mesh) : undefined;
  const needsTrees = prepareLive(st, gpu, g, sc, view);
  const draws = gpu.draws, fading = versions.fading(), share = versions.faded(now);
  const next = incoming ? inFrame('compose cells', () => shownOf(st, g, incoming)) : null;
  const season = (cover: number) => st.season.binds(gpu, st.layer, cover, st.globe !== null, st.look.mode === 'earth', st.reducedMotion);
  const current = currentOf(st);
  const deferClouds = !!mesh || st.live.need.water;
  const into = mesh ? st.terrain.paint(gpu, sc) : null;
  const overhead = inFrame('compose plates', () => {
    const deck = compose.screen(gpu, arrays.colour, current, arrays.snow, arrays.canopy, kept, sc, 1, into, season(shown.cover), surfaceOf(st, gpu, shown), deferClouds, mesh?.materialClip);
    if (next) compose.screen(gpu, arrays.colour, current, arrays.snow, arrays.canopy, next, sc, share, into, season(pending!.cover), surfaceOf(st, gpu, pending!), deferClouds, mesh?.materialClip);
    return deck;
  });
  const seen = next && share >= versions.half() ? next : kept;
  const trees = inFrame('compose trees', () => {
    const cells = needsTrees ? arrays.treeCells(seen.cells) : null;
    if (!cells) return null;
    spend('tree depth draws', 1);
    return compose.trees(gpu, arrays.trees, { ...seen, cells }, sc);
  });
  spend(BOOK.drawCalls, gpu.draws - draws);
  st.onScreen = { strays: strays(g, kept.field.cells, best, slot => behind(g, store.slot(slot)!, shown)) + (next ? strays(g, next.field.cells, incoming!, slot => behind(g, store.slot(slot)!, pending!)) : 0), fading, share, level: least(kept.field), frame: st.composed };
  const beforeLive = gpu.draws;
  st.live.drawPrepared(gpu, trees, view ? null : overhead, into);
  if (view) {
    st.terrain.draw(gpu, view, sc.dpr, null, overhead);
    st.live.drawSky(gpu);
  }
  if (st.terrain.shown !== mesh) st.overlayDirty = true;
  st.terrain.shown = mesh;
  spend('live draws', gpu.draws - beforeLive);
  spend('map screen pixels', Math.round(sc.w * sc.dpr) * Math.round(sc.h * sc.dpr));
  // Record contributing slots once. Dry views need no animation tick.
  const visible = st.beat.visible, delivery = st.land?.tiles.delivery;
  visible.clear();
  for (const view of [kept, next]) if (view) {
    const weight = !next ? 1 : view === next ? share : 1 - share;
    for (const c of view.cells) {
      const area = areaOf(cellRect(g, sc, c)) * weight;
      if (area <= 0) continue;
      for (const slot of contributingSlots(c)) {
        if (delivery?.reporting) delivery.displayed(store.slot(slot)!);
        if (arrays.water(slot) !== null) visible.add(slot);
      }
    }
  }
  st.composed++;
}

/** Clear the screen to the open sea (no plate is whole yet). */
export function clearScreen(gpu: HeldGpu): void { gpu.pass(null, [...openSea(), 1]).end(); }

/** Prepare the live layer for this view and say whether it reads the screen's tree depth. */
function prepareLive(st: MapState, gpu: HeldGpu, g: Grid, sc: Screen, ridges?: RidgeView): boolean {
  const { s, ox, oy } = sc.cam, d = sc.dpr;
  if (st.land) { st.land.drawn = d; st.land.screen = screenPage(st, g, sc); }
  const frame = { gpu, ridges, ox, oy, s, d, w: sc.w, h: sc.h, map: { w: st.w, h: st.h, cellM: st.cellM }, layerView: st.look.mode === 'layer', moment: between.now(),
    seasonBinds: () => st.versions.shown ? st.season.binds(gpu, st.layer, st.versions.shown.cover, st.globe !== null, st.look.mode === 'earth', st.reducedMotion).bindings : null };
  return st.live.prepare(frame, [0, 0, Math.round(sc.w * d), Math.round(sc.h * d)], source => spend('tree request ' + source, 1));
}
