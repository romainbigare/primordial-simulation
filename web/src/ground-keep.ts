// Which tiles are kept: the tiles a demand names (and, for one not kept, its nearest kept ancestor, which is drawn in its
// place till it comes) are pinned and never let go; so are the coarsest, which every page falls back to.
import { Kept, PlateAt, TileMeta, keyOf } from './ground-types';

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
