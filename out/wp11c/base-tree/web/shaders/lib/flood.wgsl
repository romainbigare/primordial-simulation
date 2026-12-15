// The flood's water, the parts every look of it shares: the shore's foam and wrack (`flood_lines`) over the standing sheet
// (flood_map.wgsl) and the moving flood (flood_flow.wgsl). Colours in linear light.

// The foam's tan, and the ground the water wets.
const FLOOD_FOAM_RGB = vec3f(0.5, 0.39, 0.27); const FLOOD_WET_RGB = vec3f(0.03, 0.023, 0.015);
// The debris' flecks tile every this many m (as tex.wgsl lays them).
const DEBRIS_M = 1.2;
const NOISE_K = 911;

// Foam over flood water `rgb` that is `depth` m deep at `q` m: flecks of foam gathered into slicks where the water is
// slack, and at its shore (under `SHORE_M` of depth) a lace of pale foam broken into ragged tongues with a line of wrack
// (dark sticks and reeds) at the waterline. `mats` of the water lie under debris. The surface rises `rise` m across a
// pixel there: a band of the shore is no wider in depth than `SHORE_M.y`, so a pixel that spans more of the depth holds
// it only in part, and the lace and the wrack fade as the pixel outgrows them (they are no line from far).
const SLICK_M = 90.0;
const SHORE_FOAM_RGB = vec3f(0.36, 0.3, 0.22); const SHORE_WRACK_RGB = vec3f(0.07, 0.055, 0.04); const SHORE_M = vec2f(0.03, 0.3);
// (The finer noises are of the lattice that is exact at any zoom, draw.wgsl `lat`: a place far from the map's corner is
// no float's step.)
fn flood_lines(rgb: vec3f, q: vec2f, depth: f32, e: f32, speed: f32, mats: f32, rise: f32) -> vec3f {
  let slick = ease(-0.1, 0.6, noise(q / SLICK_M, NOISE_K + 52).x) * mix(1.0, 0.5, speed);
  let flecks = ease(0.3, 0.8, noise_l(lat_turned(1.3, vec2f(0.23)), NOISE_K + 55).x * shows_at(1.3, e) + 0.5 * noise_l(lat_turned(0.4, vec2f(0.61)), NOISE_K + 56).x * shows_at(0.4, e));
  let lace = ease(-0.25, 0.45, noise_l(lat_turned(2.2, vec2f(0.77)), NOISE_K + 84).x * shows_at(2.2, e) + 0.7 * noise_l(lat_turned(0.6, vec2f(0.19)), NOISE_K + 85).x * shows_at(0.6, e));
  let kept = SHORE_M.y / (SHORE_M.y + rise);
  let fringe = kept * (1.0 - ease(SHORE_M.x, SHORE_M.y, depth)) * (0.3 + 0.7 * lace);
  let waterline = kept * (1.0 - ease(0.0, 0.07, depth)) * (0.55 + 0.45 * lace);
  let foam = clamp(0.12 * slick * flecks + 0.3 * fringe + 0.25 * waterline, 0.0, 1.0) * (1.0 - 0.6 * mats);
  let sticks = ease(0.25, 0.65, noise_l(lat_turned(0.8, vec2f(0.53)), NOISE_K + 86).x + 0.5 * noise_l(lat_turned(0.27, vec2f(0.89)), NOISE_K + 87).x) * shows_at(0.3, e);
  let wrack = kept * (1.0 - ease(SHORE_M.x, 0.45 * SHORE_M.y, depth)) * sticks;
  return mix(mix(rgb, SHORE_FOAM_RGB, foam), SHORE_WRACK_RGB, 0.6 * wrack);
}
