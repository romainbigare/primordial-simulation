// Where fire may be seen on the live map, as boxes of squares (web/src/fire.ts `Fire.boxes`): the boxes of the squares with
// flames, and the box the plumes of the core's smoke reach.
import type { FirePlanes } from './fire';

/** A box of squares: x0, y0, x1, y1 (x1, y1 past its last square). */
export type Box = [number, number, number, number];

/** The smoke reaches this far downwind, m, and spreads this share of the way gone to each side (lib/smoke.wgsl
 * `PLUME_M`, smoke.wgsl `SPREAD`). */
const PLUME_M = 8000, SPREAD = 0.5;
/** The box of a plume reaches this many times its spread to each side, so its soft edge is not cut. */
const SPREAD_BOX = 2.5;
/** A wind under this many m/s has no way of its own for the smoke (smoke.wgsl `smoke_column`). */
const CALM_WIND = 1e-3;
/** A square's numbers are blended into the squares about it (fire.wgsl `fire_plane`): the plume's box and the plates'
 * catch-up reach one square farther. */
export const BLEND_SQUARES = 1;
/** A square's flames are blended out to half a square past its edge (between the squares' centres). */
const BLEND_REACH = 0.5;
/** The boxes of the squares with flames in the planes `data` of a `w` x `h` map (the first plane's third number), grown
 * for the blend and held within the map: each row's runs of such squares, one box for runs that lie alike in rows
 * that follow one another. */
export function flameBoxes(data: Uint16Array, w: number, h: number): Box[] {
  const out: Box[] = [];
  let open = new Map<string, Box>();
  for (let y = 0; y < h; y++) {
    const next = new Map<string, Box>();
    for (let x = 0; x < w; x++) {
      if (!data[4 * (y * w + x) + 2]) continue;
      let end = x + 1;
      while (end < w && data[4 * (y * w + end) + 2]) end++;
      const key = `${x},${end}`, box = open.get(key) ?? [x, y, end, y + 1];
      if (!open.has(key)) out.push(box);
      box[3] = y + 1;
      next.set(key, box);
      x = end;
    }
    open = next;
  }
  return out.map(b => clip([b[0] - BLEND_REACH, b[1] - BLEND_REACH, b[2] + BLEND_REACH, b[3] + BLEND_REACH], [0, 0, w, h]));
}

/** Box `b` held within box `within`. */
export function clip(b: Box, within: Box): Box {
  return [Math.max(b[0], within[0]), Math.max(b[1], within[1]), Math.min(b[2], within[2]), Math.min(b[3], within[3])];
}

/** The box that holds every box of `boxes` (null: none). */
export function union(boxes: Box[]): Box | null {
  return boxes.reduce<Box | null>((a, b) => (a ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : b), null);
}

/** The box of the squares that burn or send gas to the air on a `w` x `h` map of `cellM` m squares, each grown by the
 * reach of its smoke down its own wind (`PLUME_M`) and its spread across, within the map; null: none. */
export function smokeBox(p: FirePlanes, w: number, h: number, cellM: number): Box | null {
  const reach = PLUME_M / cellM, side = SPREAD * reach;
  let b: Box | null = null;
  for (let i = 0; i < w * h; i++) {
    if (!(p.flame[i] > 0 || p.air[i] > 0)) continue;
    // (A calm air lays the smoke east, as smoke.wgsl `smoke_column` does: the box follows it, so it cuts no edge.)
    const x = i % w, y = (i / w) | 0, speed = Math.hypot(p.gustEast[i], p.gustSouth[i]), calm = speed <= CALM_WIND;
    const ex = calm ? reach : (p.gustEast[i] / speed) * reach, ey = calm ? 0 : (p.gustSouth[i] / speed) * reach;
    const sx = Math.abs(ey / reach) * SPREAD_BOX * side + BLEND_SQUARES, sy = Math.abs(ex / reach) * SPREAD_BOX * side + BLEND_SQUARES;
    const own: Box = [x + Math.min(ex, 0) - sx, y + Math.min(ey, 0) - sy, x + 1 + Math.max(ex, 0) + sx, y + 1 + Math.max(ey, 0) + sy];
    b = b ? [Math.min(b[0], own[0]), Math.min(b[1], own[1]), Math.max(b[2], own[2]), Math.max(b[3], own[3])] : own;
  }
  return b && [Math.max(Math.floor(b[0]), 0), Math.max(Math.floor(b[1]), 0), Math.min(Math.ceil(b[2]), w), Math.min(Math.ceil(b[3]), h)];
}
