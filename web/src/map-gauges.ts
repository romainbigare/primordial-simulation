// What the debug log reads of the map's plates at one moment (debug-plates.ts `PlateGauges`).
import type { PlateGauges } from './debug-plates';
import { levelsAt } from './plate-grid';
import { moving } from './map-jobs';
import { screenCover } from './map-compose';
import { screenOf } from './map-plan';
import type { MapState } from './map-state';

const MB = 2 ** 20;

/** The plates now: what the screen is covered by, what is wanted and held, what the budget has learned and the memory the arrays take. Null before the plates exist. */
export function gaugesOf(st: MapState, unsettled: string[]): PlateGauges | null {
  const g = st.grid;
  if (!g || !st.gpu) return null;
  const { uncoveredPx, softPx } = screenCover(st, g, screenOf(st, g)), { held, pinned } = st.store.counts(), queue = { cover: 0, view: 0, ahead: 0, ring: 0, asset: 0 };
  let waitingForGround = 0;
  for (const w of st.plan?.queue ?? []) { queue[w.why]++; if (!w.held && !w.ready) waitingForGround++; }
  const fine = levelsAt(g, st.cam.s * st.drawnDpr()).fine;
  return {
    uncoveredPx, softPx, settled: unsettled.length === 0, unsettled, slicePx: st.budget.units('plate', fine, moving(st)), queue, waitingForGround, held, pinned, lit: st.arrays?.litCount() ?? 0,
    msPerMp: st.budget.msPerMp(), versions: st.versions.alive().length, fades: st.versions.fading() ? 1 : 0, memoryMb: st.gpu.memory().map(([label, bytes]) => [label, bytes / MB]),
  };
}
