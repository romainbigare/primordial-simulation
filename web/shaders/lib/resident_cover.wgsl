// The field and region geometry are shared by all layers at the point.
struct ResidentPatch { cell: vec2i, first: f32, second: f32 }
fn resident_patch(q: vec2f, e: f32) -> ResidentPatch {
  let cell = clamp(vec2i(floor(q)), vec2i(0), vec2i(textureDimensions(cover_field_tex)) - 1);
  var region = ResidentPatch(cell, 0.0, 0.0);
  if (field_layers() <= PATCH_FIELDS) { return region; }
  let a = textureLoad(cover_field_tex, cell, PLACES_LAYER, 0);
  let b = textureLoad(cover_field_tex, cell, PLACES_LAYER + 1, 0);
  if (a.z <= 0.0 && b.y <= 0.0) { return region; }
  let tilt = textureLoad(cover_field_tex, cell, PLACES_LAYER + 2, 0);
  let local = q - vec2f(cell);
  let edge = max(e / land.map.x, 0.01);
  let height = resident_height(q);
  let off1 = local - a.xy;
  let off2 = local - vec2f(a.w, b.x);
  let r1 = min(a.z - length(off1), select(1e6, (b.z + dot(tilt.xy, off1 * land.map.x) - height) / max(land.map.x * 0.02, 1e-4), b.z > -9000.0));
  let r2 = min(b.y - length(off2), select(1e6, (b.w + dot(tilt.zw, off2 * land.map.x) - height) / max(land.map.x * 0.02, 1e-4), b.w > -9000.0));
  region.first = select(0.0, smoothstep(-edge, edge, r1), a.z > 0.0);
  region.second = select(0.0, smoothstep(-edge, edge, r2), b.y > 0.0) * (1.0 - region.first);
  return region;
}
fn resident_cover_at(q: vec2f, region: ResidentPatch, layer: i32) -> vec4f {
  let uv = clamp(q / vec2f(textureDimensions(cover_field_tex)), vec2f(0.0), vec2f(1.0));
  let now = textureSampleLevel(cover_field_tex, cover_field_sampler, uv, layer, 0.0);
  var result = now;
  if (between_share() < 1.0) {
    let before = textureSampleLevel(cover_field_tex, cover_field_sampler, uv, layer + field_layers(), 0.0);
    result = between_amount(before, now);
  }
  if (region.first > 0.0) { result = mix(result, field_texel(region.cell, PATCH_FIELDS + layer), region.first); }
  if (region.second > 0.0) { result = mix(result, field_texel(region.cell, PATCH_FIELDS + FIELD_LAYERS + layer), region.second); }
  return result;
}

// The same projected crown size transfers colour and shadow to individual marks.
fn field_share(width: f32, layer: i32, e: f32) -> f32 {
  return select(1.0, 1.0 - as_crown(width, e), cover_look.shown[layer] > 0.0);
}
