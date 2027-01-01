@group(0) @binding(3) var plate_colour_sampler: sampler;
// The season now (web/src/season.ts `Season.binds`): a texel a square of the map and one more all round (the squares past its edge as the map holds them: east and
// west round a globe), in six layers. The first: the line of the cells' snow (lib/season.wgsl), how much of the crowns it buries, the share of the version's leaves its
// kinds keep, how much snow its crowns hold. The second: what a texel's distance off the bark line is multiplied by to read its leaf part, and the colour its leaves have taken on since the version.
// The third holds the light multiplier, branch snow, crown weight and dryness. The fourth carries wind,
// fog and cloud. The fifth carries measured leaf fall, snow retreat, signed drying and litter coverage.
// The sixth carries the local suitability for rain, snow, blizzard and thunder.
@group(0) @binding(7) var season_tex: texture_2d_array<f32>;
// The season's bindings (lib/season.wgsl `SeasonShown`).
@group(0) @binding(8) var<uniform> season: SeasonShown;
// Repeating noise tile for leaf loss, relief, clouds and mist (fall_noise.wgsl).
@group(0) @binding(10) var fall_noise: texture_2d<f32>;
@group(0) @binding(11) var fall_sampler: sampler;
// The view and sun projections of the same cloud volume (cloud_light.wgsl).
@group(0) @binding(17) var cloud_light: texture_2d<f32>;

fn season_uv(q: vec2f) -> vec2f {
  let squares = season.info.yz;
  var at = q;
  if (season.globe.x > 0.0) { at.x = at.x - floor(at.x / squares.x) * squares.x; }
  return (at + 1.0) / (squares + 2.0);
}
