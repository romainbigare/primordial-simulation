// Store the current premultiplied by visible water. Bilinear filtering, the shore and
// level blends can all mix these six bytes linearly, including across north and at bends.
// A: coverage, velocity east and south (signed m/s biased into 0..1), open water.
// B: roughness, white water. The screen samples the waves once after blending.
struct Motion { a: vec4f, b: vec2f }
var<private> motion_out: Motion;
var<private> motion_final: Motion;
fn motion_of(share: f32, velocity: vec2f, rough: f32, white: f32, open: f32) -> Motion {
  let w = saturate(share);
  return Motion(w * vec4f(1.0, velocity * (0.5 / CURRENT_RANGE) + 0.5, open), w * saturate(vec2f(rough, white)));
}

// The wind over the water at the point `at` (m from the map's corner), m/s east and south: land.wgsl reads the world's
// own wind (web/src/land-wind.ts `set`), a program with none a steady wind along `WIND_WAY` (no_motion.wgsl).
// The wind of the world's squares, east and south, m/s, in a texture of the latest frame over the frame before, blended
// by `share` (between.wgsl); `square` is the point in squares from the map's corner.
@group(0) @binding(31) var wind_tex: texture_2d<f32>;
@group(0) @binding(32) var wind_sampler: sampler;
fn wind_in(square: vec2f, share: f32) -> vec2f {
  let size = vec2f(textureDimensions(wind_tex));
  let rows = 0.5 * size.y;
  let p = clamp(square, vec2f(0.5), vec2f(size.x - 0.5, rows - 0.5));
  let latest = textureSampleLevel(wind_tex, wind_sampler, p / size, 0.0).xy;
  let before = textureSampleLevel(wind_tex, wind_sampler, (p + vec2f(0.0, rows)) / size, 0.0).xy;
  return mix(before, latest, share);
}
