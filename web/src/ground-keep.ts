// Which tiles are kept: the tiles a demand names (and, for one not kept, its nearest kept ancestor, which is drawn in its
// place till it comes) are pinned and never let go; so are the coarsest, which every page falls back to.
import { Kept, MOST_TILES, MapOf, PlateAt, TileMeta, across, keyOf, squaresOf } from './ground-types';

/** The first of the tiles `keys` (in the order of need) that the card can hold at once beside the coarsest, which are never let go: a demand pins what it
 * names, so one that names more tiles than `MOST_TILES` leaves none to let go and the tiles first in need are never made. */
export function fitting(meta: TileMeta, map: MapOf, keys: PlateAt[]): PlateAt[] {
  const [nx, ny] = across(meta, map, meta.depths[0]);
  return keys.slice(0, MOST_TILES - nx * ny);
}

/** The keys of the tiles kept that the tiles `asked` for need, each stamped with `stamp` (the number of the demand): the
 * tile itself where it is kept, else its nearest kept ancestor. */
export function pinKeys(meta: TileMeta, kept: Map<number, Kept>, asked: PlateAt[], stamp: number): Set<number> {
  const pinned = new Set<number>();
  for (const a of asked) {
    for (let { depth, x, y } = a; depth >= meta.depths[0]; depth--, x >>= 1, y >>= 1) {
      const key = keyOf(depth, x, y), k = kept.get(key);
      if (!k) continue;
      k.asked = stamp;
      pinned.add(key);
      break;
    }
  }
  return pinned;
}

/** The tile kept that was asked for least lately and is not pinned (none of the coarsest depth, never let go). */
export function oldestUnpinned(meta: TileMeta, kept: Map<number, Kept>, pinned: Set<number>): Kept | null {
  let best: Kept | null = null;
  for (const [key, k] of kept) if (k.depth > meta.depths[0] && !pinned.has(key) && (!best || k.asked < best.asked)) best = k;
  return best;
}

/** The worker has already grown the changed-square mask by the reach of channels, shores
 * and tile gutters. Test each distinct input once, including tiles no longer resident. */
export function changedGround(meta: TileMeta, map: MapOf, squares: Uint8Array): (tile: PlateAt) => boolean {
  const seen = new Map<number, boolean>();
  return t => {
    const key = keyOf(t.depth, t.x, t.y), known = seen.get(key);
    if (known !== undefined) return known;
    const side = squaresOf(meta, map, t.depth);
    const x0 = Math.floor(t.x * side), x1 = Math.min(Math.ceil((t.x + 1) * side), map.w);
    const y0 = Math.floor(t.y * side), y1 = Math.min(Math.ceil((t.y + 1) * side), map.h);
    let changed = false;
    for (let y = y0; y < y1 && !changed; y++) for (let x = x0; x < x1; x++) {
      if (squares[y * map.w + x] === 1) { changed = true; break; }
    }
    seen.set(key, changed);
    return changed;
  };
}
