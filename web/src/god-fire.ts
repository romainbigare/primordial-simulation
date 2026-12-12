// Where the heat the Fire tool's brush holds has lit the ground (`litSites`): the places a burn grows from once the stroke
// settles (burns.ts). Its fire over the map is brush-fire.ts's.
import { unit } from './seed';

/** The brush holds about `PATCH_SITES` places, one in each square of a grid fixed to the map (moved within it by its own
 * draw); a place lights once the heat it holds passes its own draw, the heat falling from the brush's centre as the core
 * adds it, by (1 − (d/r)²)² (the core's `World::heat`), times `LIGHT_GAIN` (so the middle lights soon, the rim only as the
 * ground lights). Lighting grows from the middle out and none moves (shaders/lib/flame.wgsl `BED_GAIN` lights the flames
 * the same way). */
const PATCH_SITES = 30, LIGHT_GAIN = 1.4;

/** A place in a grid fixed to the map where the brush's heat has lit the ground (`litSites`): where, m, how far past
 * its lighting it is, and its own number (its flames' draws). */
export interface Lit { x: number; y: number; past: number; k: number }

/** The places in the brush at `at` (m) of radius `radiusM` (m) that the heat it holds, `progress` (0 to 1) of what
 * lights the ground under it, has lit, the most lit first. */
export function litSites(at: [number, number], radiusM: number, progress: number): Lit[] {
  const p = Math.min(Math.max(progress, 0), 1), step = (2 * radiusM) / Math.sqrt((4 / Math.PI) * PATCH_SITES), out: Lit[] = [];
  for (let gy = Math.floor((at[1] - radiusM) / step); gy * step <= at[1] + radiusM; gy++) {
    for (let gx = Math.floor((at[0] - radiusM) / step); gx * step <= at[0] + radiusM; gx++) {
      const x = (gx + unit(gx, gy, 1)) * step, y = (gy + unit(gx, gy, 2)) * step, d = Math.hypot(x - at[0], y - at[1]) / radiusM;
      if (d >= 1) continue;
      const past = LIGHT_GAIN * p * (1 - d * d) ** 2 - unit(gx, gy, 3);
      if (past > 0) out.push({ x, y, past, k: (gx * 31 + gy * 17) & 1023 });
    }
  }
  return out.sort((a, b) => b.past - a.past);
}
