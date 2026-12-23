// The fire of the heat a stroke of the Fire tool brings (`StrokeFire`), which air-fire.ts draws over the map, and where that
// heat has lit the ground (`litSites`): the places a burn grows from once the stroke settles (burns.ts).
import type { BrushFireSpec } from './air-fire';
import type { Stroke } from './god-paint';
import { unit } from './seed';

/** A fire that nothing holds any more dies down in this long, ms. */
const DIES_MS = 1500;

/** The fire of the newest stroke of heat: an event's own, so it burns on whatever tool is in the hand, and with none. It
 * holds while the brush brings its heat, till the map has the burn of the ground it lit (`given`), and on while the map's
 * burn plays: the map's flames are as long as the core's (a metre or two), a speck unless the map is near, so this fire
 * shows where the ground lit while it burns. Then it dies down. */
export class StrokeFire {
  private of: { st: Stroke; radiusM: number; given: boolean; heldMs: number } | null = null;

  /** Stroke `st`, its brush of radius `radiusM` m, holds the heat the core told at `now` (ms). */
  hold(st: Stroke, radiusM: number, now: number): void { this.of = { st, radiusM, given: false, heldMs: now }; }

  /** The core told what the heat of stroke `st` burnt. */
  give(st: Stroke): void { if (this.of?.st === st) this.of.given = true; }

  /** The fire of stroke `id` (none given: any) is gone. */
  clear(id?: number): void { if (id === undefined || this.of?.st.id === id) this.of = null; }

  /** The fire at `now` (ms), on squares of `squareM` m (null: none); `burning`: the map's burn plays. */
  at(now: number, squareM: number, burning: boolean): BrushFireSpec | null {
    const f = this.of;
    if (!f) return null;
    if (f.given ? burning : !f.st.letGo || f.st.lit > 0) f.heldMs = now;
    const left = 1 - Math.max(now - f.heldMs, 0) / DIES_MS, { st, radiusM } = f;
    if (left <= 0) { this.of = null; return null; }
    return st.progress > 0 ? { at: [st.now[0] * squareM, st.now[1] * squareM], radiusM, progress: st.progress * left, burstMs: st.lit > 0 ? now - st.lit : -1 } : null;
  }
}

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
