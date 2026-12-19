// uses: draw.wgsl land.wgsl between.wgsl land_fields.wgsl resident.wgsl resident_geometry.wgsl

struct GeometryOutput {
  @location(0) bank: vec4f,
  @location(1) stream: vec4f,
}

fn geometry_log(value: f32) -> f32 {
  return clamp(log2(1.0 + max(value, 0.0) * 100.0) / 16.0, 0.0, 1.0);
}

@fragment fn fs(v: Varying) -> GeometryOutput {
  let water = resident_water(resident_at(v), least_e());
  let bank = 0.5 + 0.5 * sign(water.bank) * geometry_log(abs(water.bank));
  return GeometryOutput(vec4f(water.share, bank, geometry_log(water.depth), geometry_log(water.load)),
                        vec4f(water.flow * 0.5 + 0.5, 0.5 + 0.5 * terrain_slope / (0.25 + abs(terrain_slope))));
}
