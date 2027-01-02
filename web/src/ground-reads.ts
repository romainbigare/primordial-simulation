// What the page reads of the ground's tiles on the CPU: the height, wetness index and pond of each texel of a tile, and the
// ground at a point as the land program reads it (lib/land_cells.wgsl `tile_at`, `read_tile`).
import { unhalf } from './canopy';
import { channelBlocks } from './ground-near';
import type { SamplesOf } from './land-laws';
import { GroundPoint, Kept, Lie, MapOf, PLANE_A, PLANE_B, TileMeta, keyOf, squaresOf } from './ground-types';

/** The height, wetness index and pond of each texel of the tile `data` (the first plane's first three numbers, the second plane's second), and the summary of the channels its texels name (ground-near.ts `channelBlocks`) of the tile of `depth` at column `x` and row `y` of tiles. */
export function lieOf(meta: TileMeta, data: Uint16Array, map: MapOf, samples: SamplesOf, depth: number, x: number, y: number): Lie {
  const n = (meta.size + 2 * meta.gutter) ** 2, h = new Float32Array(n), twi = new Uint16Array(n), pond = new Int16Array(n);
  let ponded = false;
  for (let t = 0; t < n; t++) {
    h[t] = unhalf(data[PLANE_A * t]) + unhalf(data[PLANE_A * t + 1]);
    twi[t] = data[PLANE_A * t + 2];
    pond[t] = Math.floor(unhalf(data[PLANE_A * n + PLANE_B * t + 1]) + 0.5) - 1;
    if (pond[t] >= 0) ponded = true;
  }
  return { h, twi, pond, ponded, ...channelBlocks(meta, map, samples, depth, x, y, data) };
}

export class GroundReader {
  /** The levels of the ponds' liquid of the latest frame, m, one a pond of the samples (NaN: none), and how many times what
   * `groundAt` answers changed (a tile kept, the levels). */
  levels: Float32Array = new Float32Array(0);
  liquidVersion = 0;
  private depthsKept: number[] = [];
  private depthsAt = -1;

  /** Reads the tiles `kept`. */
  constructor(private meta: TileMeta, private map: MapOf, private kept: Map<number, Kept>) {}

  /** What `groundAt` answers changed. */
  changed(): void { this.liquidVersion++; }

  /** The ponds' levels are `levels` now (a new array each time they change). */
  stand(levels: Float32Array): void {
    if (levels !== this.levels) { this.levels = levels; this.liquidVersion++; }
  }

  /** The depths of the tiles kept, finest first (found again once what `groundAt` answers changed). */
  private keptDepths(): number[] {
    if (this.depthsAt !== this.liquidVersion) {
      this.depthsKept = [...new Set([...this.kept.values()].map(k => k.depth))].sort((a, b) => b - a);
      this.depthsAt = this.liquidVersion;
    }
    return this.depthsKept;
  }

  /** The depth of the liquid standing over the point (x, y), m from the map's north-west corner, as the land program
   * reads it for the animals (lib/land_cells.wgsl `tile_at`, `read_tile`; herd_marks.wgsl `dry_of`), or null where no tile holds
   * the point (the GPU draws it as dry ground then): `groundAt`'s. */
  liquidAt(x: number, y: number): number | null { return this.groundAt(x, y)?.liquid ?? null; }

  /** The ground at the point (x, y), m from the map's north-west corner, as the land program reads it (lib/land.wgsl
   * `tile_at`, `read_tile`): of the finest tile kept that holds the point (`readsOf`). Null where no tile holds the point.
   * The levels are the latest frame's: the GPU blends the two frames about the moment drawn. */
  groundAt(x: number, y: number, radius?: (sample: number) => number): GroundPoint | null {
    const k = this.readsOf(x, y);
    return k ? this.blend(k, x, y, radius) : null;
  }

  /** The ground at the point (x, y), m from the map's north-west corner, of the coarsest tiles (kept always), as the GPU
   * reads the ground a flood's level stands on (lib/rock_flows.wgsl `coarse_height`); null before that tile came. A change of
   * what it answers moves `liquidVersion`. */
  coarseAt(x: number, y: number): GroundPoint | null {
    const d = this.meta.depths[0], squares = squaresOf(this.meta, this.map, d), cell_m = this.map.cell_m;
    const k = this.kept.get(keyOf(d, Math.floor(x / (squares * cell_m)), Math.floor(y / (squares * cell_m))));
    return k ? this.blend(k, x, y) : null;
  }

  /** The tile `groundAt` reads the point (x, y) from: the finest kept that holds it (a new one each time a tile is made
   * again), none where no tile does. */
  readsOf(x: number, y: number): Kept | null {
    const cell_m = this.map.cell_m;
    for (const d of this.keptDepths()) {
      const squares = squaresOf(this.meta, this.map, d), k = this.kept.get(keyOf(d, Math.floor(x / (squares * cell_m)), Math.floor(y / (squares * cell_m))));
      if (k) return k;
    }
    return null;
  }

  /** Of the tile kept `k` at the point (x, y), m: its height and wetness index blended between the four texels about the
   * point, and the depth of the liquid over it: the ponds' highest level over the height, times the share of the blend
   * that lies in a pond. */
  private blend(k: Kept, x: number, y: number, radius?: (sample: number) => number): GroundPoint {
    const { cell_m, square_depth } = this.map, side = this.meta.size + 2 * this.meta.gutter, last = side - 1;
    const texel = cell_m / 2 ** (k.depth - square_depth), qx = x / texel - (k.x * this.meta.size - this.meta.gutter) - 0.5, qy = y / texel - (k.y * this.meta.size - this.meta.gutter) - 0.5;
    const ix = Math.floor(qx), iy = Math.floor(qy), fx = qx - ix, fy = qy - iy;
    const ax = Math.min(Math.max(ix, 0), last), bx = Math.min(Math.max(ix + 1, 0), last), ay = Math.min(Math.max(iy, 0), last), by = Math.min(Math.max(iy + 1, 0), last);
    const at = [ay * side + ax, ay * side + bx, by * side + ax, by * side + bx], weight = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy];
    let height = 0, twi = 0, share = 0, high = -Infinity;
    for (let c = 0; c < 4; c++) {
      height += weight[c] * k.lie.h[at[c]];
      twi += weight[c] * unhalf(k.lie.twi[at[c]]);
      const pond = k.lie.pond[at[c]], level = pond >= 0 ? this.levels[pond] : NaN;
      if (pond >= 0) share += weight[c];
      if (level > high) high = level;
    }
    const p: GroundPoint = { h: height, twi, liquid: Math.max(high - height, 0) * share, ponded: share > 0 };
    const bank = k.lie.bank;
    if (radius && bank) {
      let inland = 0, total = 0;
      for (let c = 0; c < 4; c++) {
        const sample = bank.sample[at[c]];
        if (sample < 0) continue;
        const r = radius(sample);
        if (r <= 0) continue;
        inland += weight[c] * (Math.abs(unhalf(bank.distance[at[c]])) - r);
        total += weight[c];
      }
      if (total > 0) p.inland = inland / total;
    }
    return p;
  }
}
