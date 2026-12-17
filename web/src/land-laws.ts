// What the live map takes from the core's laws and the terrain's samples: the numbers of the laws inside a cell, the
// channel's width and depth they give, and the least detail a draw says (land.ts).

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
/** The least metres a pixel takes that the live map's draws say (draw.wgsl `least_e`), the most first: a draw whose
 * pixels take `e` m says the largest no more than `LEAST_SPARE` of `e` (else none), so its detail is chosen in these
 * steps and the picture of a view does not change with each step of a zoom. */
const LEAST_STEPS_M = [30, 3, 1, 0.5];
/** The share of the metres a pixel takes that the least is chosen within, so every pixel of the draw takes at least
 * that many (they differ by a pixel's rounding). */
const LEAST_SPARE = 0.99;
/** The least metres a pixel takes that the ground draws with where the plate's marks cover the pixel (cover.wgsl `COVERED_FROM`), where the ground shows by at most 0.235 of the colour (marks cover by `COVER_ALPHA`): its fine detail is not worked out. */
export const COVERED_LEAST = 0;
/** The least metres a pixel takes that a draw of the live map whose pixels take `e` m says (`LEAST_STEPS_M`). */
export function leastOf(e: number): number { return LEAST_STEPS_M.find(m => m <= e * LEAST_SPARE) ?? 0; }

/** The terrain's samples: across, down, and their depth. */
export interface SamplesOf { across: number; down: number; depth: number }
