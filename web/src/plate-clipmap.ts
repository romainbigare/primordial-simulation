// Camera windows hold only world keys; plate pixels and GPU layers remain in PlateStore.
import { keyOf } from './ground-types';
import { plateBounds, type Screen } from './plate-choice';
import type { Grid, PlateAt } from './plate-grid';

type Rect = [number, number, number, number]; // half-open tile coordinates
export interface ClipRegion { depth: number; at: Screen }

function subtract(a: Rect, b: Rect): Rect[] {
  const x0 = Math.max(a[0], b[0]), y0 = Math.max(a[1], b[1]);
  const x1 = Math.min(a[2], b[2]), y1 = Math.min(a[3], b[3]);
  if (x0 >= x1 || y0 >= y1) return [a];
  return [[a[0], a[1], a[2], y0], [a[0], y1, a[2], a[3]],
    [a[0], y0, x0, y1], [x1, y0, a[2], y1]].filter(r => r[0] < r[2] && r[1] < r[3]) as Rect[];
}

function rectangles(g: Grid, regions: ClipRegion[]): Map<number, Rect[]> {
  const out = new Map<number, Rect[]>();
  for (const { depth, at } of regions) {
    for (let copy = 0; copy < at.copies.length; copy++) {
      const r = plateBounds(g, at, depth, copy);
      if (!r) continue;
      const list = out.get(depth) ?? []; list.push(r); out.set(depth, list);
    }
  }
  return out;
}

/** Retain overlap and enumerate only the rectangles entering each depth. */
export class PlateClipmap {
  private windows = new Map<number, Rect[]>();
  private cells = new Map<number, PlateAt>();
  update(g: Grid, regions: ClipRegion[]): PlateAt[] {
    const next = rectangles(g, regions);
    // Tile arrivals and sub-tile camera motion usually leave every window unchanged.
    if (next.size === this.windows.size && this.unchanged(next)) return [...this.cells.values()];
    for (const [key, p] of this.cells) {
      if (!(next.get(p.depth) ?? []).some(r => p.x >= r[0] && p.x < r[2] && p.y >= r[1] && p.y < r[3])) this.cells.delete(key);
    }
    for (const [depth, rects] of next) {
      const covered = [...(this.windows.get(depth) ?? [])];
      for (const rect of rects) {
        let strips = [rect];
        for (const old of covered) strips = strips.flatMap(s => subtract(s, old));
        for (const [x0, y0, x1, y1] of strips) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
          const p = { depth, x, y }; this.cells.set(keyOf(depth, x, y), p);
        }
        covered.push(rect);
      }
    }
    this.windows = next;
    return [...this.cells.values()];
  }

  private unchanged(next: Map<number, Rect[]>): boolean {
    for (const [depth, rects] of next) {
      const old = this.windows.get(depth);
      if (!old || old.length !== rects.length) return false;
      for (let i = 0; i < rects.length; i++) for (let j = 0; j < 4; j++) if (rects[i][j] !== old[i][j]) return false;
    }
    return true;
  }
}
