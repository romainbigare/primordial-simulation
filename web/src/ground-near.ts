// Whether the ground a draw makes may lie within a channel's reach of its line (lib/river_spots.wgsl `rivers_reach`), read from a summary of the ground's tiles made once when a tile comes: the draw of a plate whose points
// all lie farther leaves the channels' code out of its program (ground-parts.ts). A tile (its gutter too) is cut into blocks of `CHANNEL_BLOCK` texels a side; of each block the summary keeps the samples its texels name, each with the
// least distance to its channel's line a point of the block may have, so the test costs a few numbers a block and a block's few samples, never a texel.
import { unhalf } from './canopy';
import { CHANNEL_BLOCK, CHANNEL_SLOTS, PLANE_A, PLANE_B, PLANE_C, type Kept, type MapOf, type PlateAt, type TileMeta, keyOf } from './ground-types';
import type { Bank } from './ground-types';
import type { SamplesOf } from './land-laws';

/** A slot with no sample, and a block that names more samples than it has slots (its test says the channels are needed). */
const EMPTY = -1, MANY = -2;
const blocksAcross = (meta: TileMeta): number => Math.ceil((meta.size + 2 * meta.gutter) / CHANNEL_BLOCK);

/** Summarize both channel samples per texel. A point may use either bed even if the other has
 * no discharge. Subtract two texels to allow for the distance from the centre and the reach margin. */
export function channelBlocks(meta: TileMeta, map: MapOf, samples: SamplesOf, depth: number, x: number, y: number, data: Uint16Array): { bank: Bank | null; near: Float32Array; sample: Int32Array } {
  const { size, gutter, step_most } = meta, side = size + 2 * gutter, n = side * side, span = 2 * step_most + 1, across = blocksAcross(meta);
  let bank: Bank | null = null;
  const near = new Float32Array(across * across * CHANNEL_SLOTS).fill(Infinity), sample = new Int32Array(across * across * CHANNEL_SLOTS).fill(EMPTY);
  const texel = map.cell_m / 2 ** (depth - map.square_depth), scale = 2 ** (samples.depth - depth), at = [x * size - gutter, y * size - gutter];
  for (let j = 0; j < side; j++) {
    for (let i = 0; i < side; i++) {
      const t = j * side + i, first = PLANE_A * n + PLANE_B * t;
      if (!data[first]) continue;
      const b = (Math.floor(j / CHANNEL_BLOCK) * across + Math.floor(i / CHANNEL_BLOCK)) * CHANNEL_SLOTS;

      const other = (PLANE_A + PLANE_B) * n + PLANE_C * t;
      for (let slot = 0; slot < 2; slot++) {
        const code = data[slot ? other : first];
        if (!code) break;
        const c = Math.round(unhalf(code)) - 1;
        const sx = Math.floor((at[0] + i + 0.5) * scale) + (c % span) - step_most;
        const sy = Math.floor((at[1] + j + 0.5) * scale) + Math.floor(c / span) - step_most;
        const k = Math.min(Math.max(sy, 0), samples.down - 1) * samples.across + Math.min(Math.max(sx, 0), samples.across - 1);
        if (!slot) {
          bank ??= { sample: new Int32Array(n).fill(EMPTY), distance: new Uint16Array(n) };
          bank.sample[t] = k;
          bank.distance[t] = data[PLANE_A * t + 3];
        }
        if (sample[b] === MANY) break;
        let s = 0;
        while (s < CHANNEL_SLOTS && sample[b + s] !== EMPTY && sample[b + s] !== k) s++;
        if (s === CHANNEL_SLOTS) { sample[b] = MANY; break; }
        const d = Math.abs(unhalf(data[slot ? other + 1 : PLANE_A * t + 3])) - 2 * texel;
        sample[b + s] = k;
        near[b + s] = Math.min(near[b + s], d);
      }
    }
  }
  return { bank, near, sample };
}

/** Whether a point of `window` (m from the map's north-west corner: west, north, east, south) may lie within a channel's reach of its line, of the tiles `tiles` it reads, held by `kept` (a tile not kept: it may): where a block the window
 * touches names a sample whose line may be within `reach(sample)`, m, of a point of it (at most a block more than the texels', so the test errs to say it may); `most` is the reach of the greatest discharge, past which no sample counts. */
export function channelNear(kept: Map<number, Kept>, meta: TileMeta, map: MapOf, tiles: PlateAt[], window: number[], most: number, reach: (sample: number) => number): boolean {
  const { size, gutter } = meta, across = blocksAcross(meta), { cell_m, square_depth } = map;
  for (const t of tiles) {
    const lie = kept.get(keyOf(t.depth, t.x, t.y))?.lie;
    if (!lie) return true;
    const texel = cell_m / 2 ** (t.depth - square_depth), at = [t.x * size - gutter, t.y * size - gutter];
    const blocks = (lo: number, hi: number, o: number): [number, number] => [Math.max(Math.floor((Math.floor(lo / texel) - o - 1) / CHANNEL_BLOCK), 0), Math.min(Math.floor((Math.floor(hi / texel) - o + 1) / CHANNEL_BLOCK), across - 1)];
    const [i0, i1] = blocks(window[0], window[2], at[0]), [j0, j1] = blocks(window[1], window[3], at[1]);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const b = (j * across + i) * CHANNEL_SLOTS;
        if (lie.sample[b] === MANY) return true;
        for (let s = 0; s < CHANNEL_SLOTS && lie.sample[b + s] !== EMPTY; s++) if (lie.near[b + s] <= most && lie.near[b + s] <= reach(lie.sample[b + s])) return true;
      }
    }
  }
  return false;
}
