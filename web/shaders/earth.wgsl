// uses: draw.wgsl water.wgsl motion.wgsl no_motion.wgsl style.wgsl season.wgsl crag.wgsl stone.wgsl ice.wgsl colour_spot.wgsl colour_ground.wgsl liquid_colour.wgsl colour.wgsl hollows.wgsl no_detail.wgsl no_burn.wgsl no_scar_spot.wgsl earth.wgsl
// A tape's map in view: the fields of its squares drawn in the view's colours at each pixel of the screen (no crown's share in its alpha: lib/season.wgsl).

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  let h = spline(height_field, v.uv);
  let rgb = in_view(spot_at(v.uv, h, metres_a_pixel(v.uv)), v.uv);
  return vec4f(clamp(rgb / 255.0, vec3f(0.0), vec3f(1.0)), 0.0);
}
