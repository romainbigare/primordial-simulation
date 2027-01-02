// A lake or sea wets this horizontal strip, capped in rise on steep banks.
const SHORE_WET_M = vec2f(0.24, 0.044);
const SHORE_WET_MIN_GRADE = 0.035;
// Horizontal extent, wavelengths and offsets in metres of ledges down to loose pebbles.
const SHORE_BAND_M = vec2f(1.2, 3.6);
const SHORE_WAVE_M = vec3f(8.0, 1.4, 0.26);
const SHORE_OFFSET_M = vec3f(0.72, 0.23, 0.06);
const SHORE_GRADE = vec2f(0.025, 0.35);
const SHORE_STREAM = 864;

// Use one waterline above and below the surface so the bed, ice and swash meet.
fn shore_cut(g: Tiled, grade: f32, cut: f32, e: f32) -> f32 {
  if (!styled() || g.water.y <= 0.0 || unseen(SHORE_WAVE_M.x)) { return cut; }
  let slope = clamp(grade, SHORE_GRADE.x, SHORE_GRADE.y);
  let distance = abs(g.water.x - g.h + cut - FILM_M) / slope;
  let fade = 1.0 - smoothstep(SHORE_BAND_M.x, SHORE_BAND_M.y, distance);
  if (fade <= 0.0) { return cut; }
  var edge = SHORE_OFFSET_M.x * shows_at(SHORE_WAVE_M.x, e) * noise_l(lat_turned(SHORE_WAVE_M.x, vec2f(0.0)), SHORE_STREAM).x;
  if (!unseen(SHORE_WAVE_M.y)) {
    edge += SHORE_OFFSET_M.y * shows_at(SHORE_WAVE_M.y, e) * noise_l(lat_axes(SHORE_WAVE_M.y, vec2f(0.0)), SHORE_STREAM + 1).x;
    edge += SHORE_OFFSET_M.z * shows_at(SHORE_WAVE_M.z, e) * noise_l(lat_turned(SHORE_WAVE_M.z, vec2f(0.0)), SHORE_STREAM + 2).x;
  }
  return cut + fade * edge * slope;
}

// Flowering needs thawed, unsalted soil above the wash. The shore material
// is read before the river adds its bar, so damp banks cannot override snow or sand.
const BLOOM_WARM_K = vec2f(276.15, 284.15);
const BLOOM_HOT_K = vec2f(306.0, 321.0);
const BLOOM_CLEAR_M = vec2f(0.03, 0.28); // Rise above the water.
const BLOOM_THAW = 0.85; // Bare margin in snow-line units.
const BLOOM_ICE = 0.14; // Frozen fraction that closes the flower patch.
const BLOOM_BEACH = 0.12; // Fraction of beach or swash that closes it.
// Grasses can bind sandy loam after the flowers thin out. On loose
// sand neither layer takes root. Use the same sand share as the soil texture.
const TUFT_SAND = 0.7;
fn tuft_site(p: Spot, margin: f32) -> vec2f {
  if (!styled()) { return vec2f(1.0); }
  let warmth = ease(BLOOM_WARM_K.x, BLOOM_WARM_K.y, p.t) * ease(BLOOM_HOT_K.y, BLOOM_HOT_K.x, p.t);
  let thaw = ease(0.0, BLOOM_THAW, margin) * (1.0 - ease(0.0, BLOOM_ICE, p.ice));
  let soil = 1.0 - ease(0.0, BLOOM_BEACH, max(p.sand, p.swash.x));
  let dune = 1.0 - ease(DUNE_SKIN_M.x, DUNE_SKIN_M.y, p.dune);
  let room = warmth * thaw * soil * dune * ease(BLOOM_CLEAR_M.x, BLOOM_CLEAR_M.y, p.over);
  let sand = sandy_of(p.grain);
  return vec2f(room * (1.0 - ease(TUFT_SAND, 1.0, sand)), 1.0 - sand);
}
