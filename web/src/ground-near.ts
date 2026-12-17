// Whether the ground a draw makes may lie within a channel's reach of its line (lib/river_spots.wgsl `rivers_reach`), read from the ground's tiles on the CPU: the draw of a plate whose points all lie farther
// leaves the channels' code out of its program (ground-parts.ts).
import { type Kept, type MapOf, type PlateAt, type TileMeta, keyOf } from './ground-types';
import type { SamplesOf } from './land-laws';

/** Whether a point of `window` (m from the map's north-west corner: west, north, east, south) may lie within a channel's reach of its line, of the tiles `tiles` it reads, held by `kept` (a tile not kept: it may). A point reads the texel nearest
 * it, up to a texel from its centre, and the reach adds a texel (`rivers_reach`'s): a texel that names a channel's sample (`Lie.code`, stepped from the sample that holds its centre as lib/land_tile.wgsl `sample_of` steps it, of `samples`) counts
 * where its line's distance less two texels is within `reach(sample)`, m (the sample's index across and down); `most` is the reach of the greatest discharge, past which no texel counts. */
export function channelNear(kept: Map<number, Kept>, meta: TileMeta, map: MapOf, tiles: PlateAt[], window: number[], samples: SamplesOf, most: number, reach: (sample: number) => number): boolean {
  const { size, gutter, step_most } = meta, side = size + 2 * gutter, span = 2 * step_most + 1, { cell_m, square_depth } = map;
  for (const t of tiles) {
    const lie = kept.get(keyOf(t.depth, t.x, t.y))?.lie;
    if (!lie) return true;
    const texel = cell_m / 2 ** (t.depth - square_depth), at = [t.x * size - gutter, t.y * size - gutter], scale = 2 ** (samples.depth - t.depth);
    const texels = (lo: number, hi: number, o: number): [number, number] => [Math.max(Math.floor(lo / texel) - o - 1, 0), Math.min(Math.floor(hi / texel) - o + 1, side - 1)];
    const [i0, i1] = texels(window[0], window[2], at[0]), [j0, j1] = texels(window[1], window[3], at[1]);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const n = j * side + i, near = lie.line[n] - 2 * texel;
        if (near > most) continue;
        const c = lie.code[n] - 1, sx = Math.floor((at[0] + i + 0.5) * scale) + (c % span) - step_most, sy = Math.floor((at[1] + j + 0.5) * scale) + Math.floor(c / span) - step_most;
        if (near <= reach(Math.min(Math.max(sy, 0), samples.down - 1) * samples.across + Math.min(Math.max(sx, 0), samples.across - 1))) return true;
      }
    }
  }
  return false;
}
