// uses: draw.wgsl water.wgsl motion.wgsl no_motion.wgsl style.wgsl season.wgsl crag.wgsl stone.wgsl ice.wgsl colour_spot.wgsl colour_ground.wgsl liquid_colour.wgsl colour.wgsl hollows.wgsl no_detail.wgsl no_burn.wgsl no_scar_spot.wgsl earth.wgsl
// The map class of each square (a pixel a square, at its centre) as its red byte, for the page to read back.

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  let h = spline(height_field, v.uv);
  return vec4f(f32(tape_colour(spot_at(v.uv, h, metres_a_pixel(v.uv))).kind) / 255.0, 0.0, 0.0, 1.0);
}
