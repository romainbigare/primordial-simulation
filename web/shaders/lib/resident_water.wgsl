// The geometry pass packs coverage, signed bank distance, depth and sediment in
// bank_field, and the channel direction in stream_field. Distances use logarithmic
// encoding so both narrow banks and distant ground fit in an 8-bit channel.
struct ResidentWater {
  share: f32,
  bank: f32,
  depth: f32,
  flow: vec2f,
  load: f32,
}
@group(0) @binding(1) var bank_field: texture_2d<f32>;
@group(0) @binding(2) var stream_field: texture_2d<f32>;

// The stream texture also holds the slopes used for both shore distance and shading.
fn resident_slope() -> vec2f {
  let d = 2.0 * textureLoad(stream_field, screen_pixel, 0).zw - 1.0;
  return 0.25 * d / max(vec2f(0.01), 1.0 - abs(d));
}
fn resident_water(q: vec2f, e: f32) -> ResidentWater {
  let p = resident_pixel(q);
  let bank = textureLoad(bank_field, p, 0);
  let stream = textureLoad(stream_field, p, 0);
  let signed = 2.0 * bank.y - 1.0;
  let distance = sign(signed) * (exp2(abs(signed) * 16.0) - 1.0) * 0.01;
  let depth = (exp2(bank.z * 16.0) - 1.0) * 0.01;
  let load = (exp2(bank.w * 16.0) - 1.0) * 0.01;
  return ResidentWater(bank.x, distance, depth, stream.xy * 2.0 - 1.0, load);
}
