// The current month's local change at a map-square coordinate: measured crown leaf loss,
// snow-cover retreat, signed drying, and the share covered by litter. All four are
// blended between turns.
fn season_change(q: vec2f) -> vec4f {
  if (season.info.x <= 0.0) { return vec4f(0.0); }
  let size = season.info.yz;
  var at = q;
  if (season.globe.x > 0.0) { at.x -= floor(at.x / size.x) * size.x; }
  return textureSampleLevel(season_tex, plate_colour_sampler, (at + 1.0) / (size + 2.0), 4, 0.0);
}
