// Rank missing source windows as a unit so their plates and ground agree on which visible detail to finish.
import { type Screen, areaOf, cellRect, cellsInView, windowOf } from './plate-choice';
import { type Grid, type PlateAt, isBase, levelsAt } from './plate-grid';
import { FIELD_SUB } from './layout';
import { squaresOf } from './ground-types';
import { placeKey } from './plate-store';
import type { Point } from './gesture';

interface Request { at: PlateAt; bundle?: number }

/** Order the already admitted plates of the shown version. Keep base coverage first, then the source
 * under the fingers and its neighbours by visible area per remaining millisecond. A shared plate takes
 * the first rank that needs it. A partial window cannot earn priority by omitting expensive ancestors. */
export function orderSources(g: Grid, sc: Screen, queue: Request[], focal: Point | null, held: (at: PlateAt) => boolean,
  dependencies: Map<number, PlateAt[]>, plateMs: number, groundMs: (tile: PlateAt) => number): void {
  const fine = levelsAt(g, sc.cam.s * sc.dpr).fine;
  const queued = new Map(queue.map(w => [placeKey(w.at), w]));
  const x = focal?.x ?? sc.w / 2, y = focal?.y ?? sc.h / 2;
  const costs = new Map<number, number>();
  const groups = [];
  for (const at of cellsInView(g, sc, fine)) {
    const jobs: Request[] = [], tiles = new Set<number>();
    let ms = 0, complete = true;
    for (const p of windowOf(g, at, fine)) {
      const key = placeKey(p), job = queued.get(key);
      if (!job) {
        if (!held(p)) { complete = false; break; }
        continue;
      }
      jobs.push(job);
      ms += plateMs;
      for (const tile of dependencies.get(key) ?? []) {
        const id = placeKey(tile);
        if (tiles.has(id)) continue;
        tiles.add(id);
        if (!costs.has(id)) costs.set(id, groundMs(tile));
        ms += costs.get(id)!;
      }
    }
    if (!complete || !jobs.length) continue;
    let area = 0, distance = Infinity;
    for (let copy = 0; copy < sc.copies.length; copy++) {
      const rect = cellRect(g, sc, { at, copy }), [left, top, right, bottom] = rect;
      const pixels = areaOf(rect);
      if (!pixels) continue;
      area += pixels;
      const dx = Math.max(left - x, 0, x - right), dy = Math.max(top - y, 0, y - bottom);
      distance = Math.min(distance, dx * dx + dy * dy);
    }
    groups.push({ jobs, focal: distance === 0, gain: area / (ms * (1 + distance / (sc.w * sc.h))) });
  }
  groups.sort((a, b) => +b.focal - +a.focal || b.gain - a.gain);
  groups.forEach(({ jobs }, i) => { for (const job of jobs) job.bundle ??= i + 1; });
  // The focus field can climb only one level per neighbouring subcell. Start the surrounding
  // coarse draws before their absence can hold down the centre. Ground still travels in whole bundles.
  const step = squaresOf(g.meta, g.map, fine) * sc.cam.s / FIELD_SUB;
  const ranked = queue.map(job => {
    const at = job.at;
    let distance = Infinity;
    if (at.depth <= fine) for (let copy = 0; copy < sc.copies.length; copy++) {
      const rect = cellRect(g, sc, { at, copy });
      if (areaOf(rect)) distance = Math.min(distance, Math.max(0, rect[0] - x, x - rect[2], rect[1] - y, y - rect[3]));
    }
    // Bound the lead to the steps across one plate so the rest of the screen keeps advancing.
    const rank = isBase(g, at) ? -1 : distance === Infinity ? Infinity : at.depth + Math.min(FIELD_SUB - 1, distance / step);
    return { job, rank };
  });
  ranked.sort((a, b) => a.rank - b.rank || (a.job.bundle ?? Infinity) - (b.job.bundle ?? Infinity));
  ranked.forEach(({ job }, i) => { queue[i] = job; });
}
