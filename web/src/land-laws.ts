// What the live map takes from the core's laws and the terrain's samples: the numbers of the laws inside a cell, the
// channel's width and depth they give, and the least detail a draw says (land.ts).

import { RIVERS_REACH_BANKS, RIVERS_REACH_M } from './layout';

/** The numbers of the laws inside a cell as the core sends them (wasm/src/frames.rs `meta`, `Physics`), the discharge per
 * metre a css pixel takes past which a channel shows as a line, m³/s per m, and that line's law (its css pixels, the
 * power it widens by, the most times: view/src/ground/channels.rs `LINE_PX`), and the volume of a mol of the key
 * liquid, m³. */
export interface Laws { soil_m: number; wet_depth: number; rooted_from: number; channel_width: number; channel_width_exp: number; channel_depth: number; channel_depth_exp: number; line: number; line_law: [number, number, number]; flood: number; station: number; film: number; flood_load: number; liquid_m3: number }
/** How many times its mean depth a channel's water is deepest in its thread (a parabola across: land.wgsl `BED_MIDDLE`). */
export const THREAD_DEEP = 1.5;
/** A channel that carries `q` m³/s as the map draws it (rock_channel.wgsl `banks_of`, `channel_of`): the width of its water at that
 * flow, m (the bed its floods cut, `Laws.flood` times the flow wide, of which the water takes `flood` to the power minus
 * `station`), and its mean depth, m; the water is `THREAD_DEEP` times as deep in its thread. */
export function channelAt(l: Laws, q: number): { width: number; depth: number } {
  return { width: l.channel_width * (l.flood * q) ** l.channel_width_exp * l.flood ** -l.station, depth: l.channel_depth * q ** l.channel_depth_exp };
}
/** The farthest from its line a channel that carries up to `q` m³/s marks the ground, m, seen at `e` m a pixel over `drawn` pixels a css pixel, without the tile's texel (lib/river_spots.wgsl `rivers_reach`, which says why;
 * `banks_of` and `line_most` are the half width of its bed's law at `Laws.flood` times the flow, and of the widest line it is drawn as). */
export function riversReach(l: Laws, drawn: number, q: number, e: number): number {
  const banks = 0.5 * l.channel_width * (l.flood * q) ** l.channel_width_exp, lineMost = 0.5 * l.line_law[0] * l.line_law[2] * e * drawn;
  return RIVERS_REACH_BANKS * banks + 2 * lineMost + 3 * e + RIVERS_REACH_M;
}
/** The terrain's samples: across, down, their depth, and whether they can hold wind deposits and the inherited field’s direction in radians. */
export interface SamplesOf { across: number; down: number; depth: number; dunes: boolean; duneAngle: number | null }
