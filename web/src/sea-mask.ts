// The sea's squares of a world, made when a wave first asks and kept for that world (the waves' shore).
import type { World } from './data';
import { wetOf } from './earth';
import type { SeaMask } from './brush-wave';

/** A square of the sea has at least this many squares of the sea or the map's edge in the nine about it. */
const SEA_NEIGHBOURS = 6;

export class SeaMasks {
  private kept: { world: World; mask: SeaMask } | null = null;

  /** The sea's squares of `world` at frame `frame`: made the first time, then kept while `world` is the same. */
  of(world: World, frame: number): SeaMask {
    if (this.kept?.world !== world) {
      const wide = wetOf(world, frame).sea, W = world.meta.w, H = world.meta.h;
      // (The sea is the wide water: a river or an estuary one or two squares across, wet and joined to the sea, is not.)
      const sea = Uint8Array.from(wide, (s, i) => {
        if (!s) return 0;
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const x = (i % W) + dx, y = ((i / W) | 0) + dy;
          if (x < 0 || y < 0 || x >= W || y >= H || wide[y * W + x]) n++;
        }
        return n >= SEA_NEIGHBOURS ? 1 : 0;
      });
      this.kept = { world, mask: { sea, w: world.meta.w, h: world.meta.h } };
    }
    return this.kept.mask;
  }
}
