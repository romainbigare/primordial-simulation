// Resident inputs describe the entire world. The draw maps a clipped rectangle
// directly to squares, independently of every vegetation tile and its focus.
@group(0) @binding(18) var rock_field: texture_2d_array<f32>;
@group(0) @binding(19) var world_sampler: sampler;
@group(0) @binding(7) var<uniform> landscape_frame: vec4f;
var<private> screen_pixel: vec2i;
fn resident_at(v: Varying) -> vec2f {
  screen_pixel = vec2i(v.px);
  pix_origin = landscape_frame.xy;
  pix_local = landscape_frame.zw + (v.px - draw.rect.xy) * least_e();
  return v.uv;
}
fn resident_pixel(q: vec2f) -> vec2i { return screen_pixel; }
fn resident_time() -> f32 { return between_real_s(); }
fn resident_index(p: vec2i) -> vec2i {
  let size = vec2i(land.samples.xy);
  let x = select(clamp(p.x, 0, size.x - 1), (p.x + size.x) % size.x, land.sun.y > 0.0);
  return vec2i(x, clamp(p.y, 0, size.y - 1));
}
fn resident_sample(p: vec2i, plane: i32) -> vec4f {
  return textureLoad(rock_field, resident_index(p), plane, 0);
}
fn resident_rock(q: vec2f, plane: i32) -> vec4f {
  let uv = q / land.map.yz;
  if (land.sun.y > 0.0 && min(uv.x, 1.0 - uv.x) * land.samples.x < 0.5) {
    let p = uv * land.samples.xy - 0.5;
    let i = vec2i(floor(p));
    let f = fract(p);
    return mix(mix(resident_sample(i, plane), resident_sample(i + vec2i(1,0), plane), f.x),
               mix(resident_sample(i + vec2i(0,1), plane), resident_sample(i + vec2i(1,1), plane), f.x), f.y);
  }
  return textureSampleLevel(rock_field, world_sampler, uv, plane, 0.0);
}
fn resident_height(q: vec2f) -> f32 {
  let uv = clamp(q / land.map.yz, vec2f(0.0), 1.0 - 0.5 / land.samples.xy);
  return resident_rock(q, 3).y + resident_rock(q, 8).z + land.sun.z * textureSampleLevel(flows, world_sampler, uv * vec2f(1.0, 0.5), 0.0).z;
}
fn resident_pond(index: i32) -> vec2f { return pond_of(index); }
fn resident_corners(q: vec2f) -> Corners {
  var c = corners(q);
  if (land.sun.y > 0.0) {
    let w = i32(land.map.y);
    for (var i = 0; i < 4; i++) { c.at[i].x = (c.at[i].x + w) % w; }
  }
  return c;
}
fn resident_cell(q: vec2f, plane: i32) -> vec4f { return blended(plane, resident_corners(q)); }

// Blend coverage rather than ice depth. A cell with deep snow must not
// extend a solid white square all the way to the centre of its neighbours.
fn resident_ice(q: vec2f, dry: bool) -> f32 {
  let c = resident_corners(q);
  var share = 0.0;
  for (var i = 0; i < 4; i++) {
    let ground = cell(GROUND, c.at[i]);
    var ice = ground.w;
    if (dry && ground.z < 0.0) { ice = cell(LAND_ICE, c.at[i]).x; }
    share += c.w[i] * snow_of(ice, 0.0, 0.0);
  }
  return share;
}
