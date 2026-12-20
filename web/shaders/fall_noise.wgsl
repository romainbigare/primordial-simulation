// uses: draw.wgsl water.wgsl style.wgsl season.wgsl
// PlateCompose.bake draws one repeating tile. Red holds leaf loss, surface relief and cloud noise.
// Green, blue and alpha hold the broad mist banks, their billows and their finest wisps.

// Displacement in gradient cells bends the mist banks.
const AIR_BAKE_WARP_CELLS = 3.8;

// Each octave spans a power of two cells. The packed east gradient wraps at the full
// table width, so the last column of a shorter period takes its neighbour from column zero.
fn air_bake_noise(p: vec2f, period: i32, stream: i32) -> f32 {
  let at = p * (f32(period) / f32(NOISE_SIDE));
  let mask = vec2i(period - 1);
  let cell = vec2i(floor(at)) & mask;
  let next = (cell + vec2i(0, 1)) & mask;
  var south = gradient_pair(cell, stream);
  var north = gradient_pair(next, stream);
  if (cell.x == mask.x) {
    south = vec4f(south.xy, gradient_pair(vec2i(0, cell.y), stream).xy);
    north = vec4f(north.xy, gradient_pair(vec2i(0, next.y), stream).xy);
  }
  return clamp(NOISE_GAIN * gradient_at(fract(at), south, north).x, -1.0, 1.0);
}

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  let p = (floor(v.px.xy) + 0.5) / f32(FALL_NOISE_CELL);
  // Two slow displacement fields fold the fine structure into irregular, connected pools.
  let warp = vec2f(air_bake_noise(p, 16, 17), air_bake_noise(p, 16, 91));
  let q = p + AIR_BAKE_WARP_CELLS * warp;
  let broad = 0.68 * air_bake_noise(q, 8, 37) + 0.32 * air_bake_noise(q, 16, 37);
  let billow = 0.56 * air_bake_noise(q, 32, 71) + 0.29 * air_bake_noise(q, 64, 71) + 0.15 * air_bake_noise(q, 128, 71);
  let wisps = 0.58 * air_bake_noise(p, 128, 113) + 0.42 * noise(q, 113).x;
  return vec4f(0.5 + 0.5 * noise(p, LEAF_FALL_STREAM).x,
    0.5 + 0.5 * broad, 0.5 + 0.5 * billow, 0.5 + 0.5 * wisps);
}
