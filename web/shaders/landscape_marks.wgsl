// uses: draw.wgsl ragged.wgsl land.wgsl between.wgsl land_fields.wgsl resident.wgsl trail.wgsl blows.wgsl

// Trails and tool marks cover the grass with the exposed, packed ground.
@fragment fn fs(v: Varying) -> @location(0) vec4f {
  let e = least_e();
  let at = resident_at(v) * land.map.x;
  let trail = trail_at(at, e);
  let marks = blows_on(vec2f(0.0), at, e);
  let worn = max(trail.y, marks.x);
  let lodged = max(trail.z, marks.y);
  let alpha = clamp(max(worn * 0.8, lodged * 0.3), 0.0, 1.0);
  let colour = mix(vec3f(0.24, 0.22, 0.13), vec3f(0.25, 0.19, 0.12), worn);
  return vec4f(colour * alpha, alpha);
}
