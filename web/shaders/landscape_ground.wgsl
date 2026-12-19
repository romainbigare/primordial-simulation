// uses: draw.wgsl land.wgsl between.wgsl land_fields.wgsl resident.wgsl resident_water.wgsl season.wgsl resident_snow.wgsl ragged.wgsl water.wgsl style.wgsl sprites.wgsl snag_sprites.wgsl heights.wgsl detail_names.wgsl tex.wgsl detail.wgsl resident_ground.wgsl
@fragment fn fs(v: Varying) -> @location(0) vec4f {
  let q = resident_at(v);
  let e = least_e();
  return vec4f(resident_ground(q, e), 1.0);
}
