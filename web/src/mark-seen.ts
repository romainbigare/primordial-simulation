// When a mark of the small god tools is seen (debug-watch.ts and the picture tool's `hits` ask; nothing draws from it). A plate holds a mark where the
// version it is drawn of lists it (`Slot.marks`: the ground's marks and the plant cover's are drawn from that list); the screen shows the mark where
// every plate it reads under it holds it.
import { shownSlots } from './map-compose';
import type { MapState } from './map-state';
import { contributingSlots, drawCells } from './plate-focus';
import { overlaps, squaresOfPlate } from './plate-grid';

/** A blow's mark as it was named: the tool, its middle and reach (squares), its seed, and the times (performance.now, ms) it was named and its blow meets the ground. */
export interface NamedMark { tool: 'stomp' | 'flick'; at: [number, number]; reachSq: number; seed: number; namedMs: number; atMs: number }

/** Whether every plate the screen reads under mark `m` holds it (while a fade runs, the plates of both versions). False where the screen shows none of the mark's place. */
export function markSeen(st: MapState, m: NamedMark): boolean {
  const g = st.grid, field = st.sharp.field;
  if (!g || !field || !st.versions.shown) return false;
  const under: [number, number, number, number] = [m.at[0] - m.reachSq, m.at[1] - m.reachSq, m.at[0] + m.reachSq, m.at[1] + m.reachSq];
  let cells = 0;
  for (const incoming of st.versions.fading() ? [false, true] : [false]) {
    for (const c of drawCells(g, field, shownSlots(st, g, incoming))) {
      if (!overlaps(squaresOfPlate(g, c.at), under)) continue;
      const slots = contributingSlots(c);
      if (!slots.length || !slots.every(slot => st.store.slot(slot)?.marks?.some(b => b.seed === m.seed))) return false;
      cells++;
    }
  }
  return cells > 0;
}
