// What the debug log reads of the map's plates at one moment (debug-plates.ts `PlateGauges`).
import type { PlateGauges } from './debug-plates';
import { pace } from './map-camera';
import { screenCover, shownSlots } from './map-compose';
import { screenOf } from './map-plan';
import type { MapState } from './map-state';
import { placeKey } from './plate-store';
import { levelsAt, squaresOfPlate, type Grid } from './plate-grid';
import { areaOf, cellRect, type Screen } from './plate-choice';
import { drawCells, levelAt } from './plate-focus';

const MB = 2 ** 20;

/** The plates now: what the screen is covered by, what is wanted and held, what the budget thinks a megapixel costs and the memory the arrays take. Null before the plates exist. */
export function gaugesOf(st: MapState, unsettled: string[]): PlateGauges | null {
  const g = st.grid;
  if (!g || !st.gpu) return null;
  const sc = screenOf(st, g), { uncoveredPx, softPx } = screenCover(st, g, sc), displayedSoftPx = displayedSoftness(st, g, sc, softPx.length), { held } = st.store.counts(), queue = { rank: 0, asset: 0 };
  let waitingForGround = 0;
  for (const w of st.plan?.queue ?? []) { queue[w.why]++; if (!w.held && !w.ready) waitingForGround++; }
  const plan = st.plan;
  const blockers = st.versions.pending && plan ? plan.queue.filter(w => !w.refinement && !w.held && (plan.mirror.has(placeKey(w.at)) || !st.versions.shown)) : [];
  const missing = blockers.flatMap(w => plan!.dependencies.get(placeKey(w.at)) ?? []);
  const blocked = { plates: blockers.length, ready: blockers.filter(w => w.ready).length, oldest: st.land?.tiles.blocker(missing, performance.now()) ?? null };
  return {
    presentedDpr: (st.gpuCv?.width ?? 0) / Math.max(1, st.cv.clientWidth),
    blocked, uncoveredPx, softPx, displayedSoftPx, settled: unsettled.length === 0, unsettled, slicePx: st.budget.units('plate', pace(st)), queue, waitingForGround, held, lit: st.beat.visible.size, cut: levelsAt(g, st.cam.s * st.drawnDpr()).cut, stolen: st.arrays?.stolen() ?? { trees: 0, water: 0, inUse: { trees: 0, water: 0 } },
    msPerMp: st.budget.msPerMp(), versions: st.versions.alive().length, fades: st.versions.fading() ? 1 : 0, memoryMb: st.gpu.memory().map(([label, bytes]) => [label, bytes / MB]),
  };
}

/** Sample displayed plate contributions over the visible part of each cell. */
function displayedSoftness(st: MapState, g: Grid, sc: Screen, bins: number): number[] {
  const result = new Array<number>(bins).fill(0), field = st.sharp.field;
  if (!field || !st.versions.shown) return result;
  const samples = 4;
  for (const c of drawCells(g, field, shownSlots(st, g))) {
    const rect = cellRect(g, sc, c), area = areaOf(rect) / samples ** 2;
    if (!area) continue;
    const [west, north, east] = squaresOfPlate(g, c.at), side = (east - west) * sc.cam.s;
    const left = sc.copies[c.copy] + west * sc.cam.s, top = sc.cam.oy + north * sc.cam.s;
    for (let y = 0; y < samples; y++) for (let x = 0; x < samples; x++) {
      const tx = (rect[0] + (rect[2] - rect[0]) * (x + 0.5) / samples - left) / side;
      const ty = (rect[1] + (rect[3] - rect[1]) * (y + 0.5) / samples - top) / side;
      const level = levelAt(field, c, tx, ty), low = Math.floor(level), fraction = level - low;
      for (const [depth, weight] of [[low, 1 - fraction], [low + 1, fraction]]) {
        const link = c.chain[Math.max(0, Math.min(c.chain.length - 1, c.top - depth))];
        if (link.at) result[Math.max(0, Math.min(field.n - link.at.depth, bins - 1))] += area * weight;
      }
    }
  }
  return result;
}
