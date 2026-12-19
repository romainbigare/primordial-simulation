// uses: draw.wgsl ragged.wgsl land.wgsl between.wgsl land_fields.wgsl resident.wgsl resident_water.wgsl fire.wgsl fire_burn.wgsl

// The scar's dry share follows the same resident water drawn over it.
fn saturated_at(at: vec2f) -> f32 {
  return resident_water(at / land.map.x, least_e()).share;
}

// Fire's char and ash cover the ground and grass with premultiplied colour.
@fragment fn fs(v: Varying) -> @location(0) vec4f {
  if (fire.map.x <= 0.0) { return vec4f(0.0); }
  let e = least_e();
  let at = resident_at(v) * land.map.x;
  let f = fire_at(at);
  let scar = scar_of(f, burn_at(at, e), at, e);
  let scorch = scar.w * (1.0 - scar.y);
  let alpha = scar.x * max(max(scar.y, scar.z), scorch);
  let soil = vec3f(0.20, 0.12, 0.07);
  let ash = vec3f(0.36, 0.35, 0.33);
  let colour = mix(mix(soil, CHAR, scar.y), ash, scar.z * 0.45);
  return vec4f(colour * alpha, alpha);
}
