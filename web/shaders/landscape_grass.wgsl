// uses: draw.wgsl land.wgsl between.wgsl land_fields.wgsl resident.wgsl cover_layers.wgsl water.wgsl style.wgsl sprites.wgsl snag_sprites.wgsl heights.wgsl detail_names.wgsl tex.wgsl resident_water.wgsl season.wgsl resident_snow.wgsl resident_cover.wgsl resident_grass.wgsl

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  let q = resident_at(v);
  let e = least_e();
  return resident_vegetation(q, e);
}
