// uses: draw.wgsl plate_cells.wgsl
// The trees' depth (lib/live_depth.wgsl) of the screen's cells (web/src/plate-compose.ts `trees`): each cell writes the bytes of its fine
// source's depth plate, the nearest texel of the plate at each pixel and never a blend of two: a depth is a number, and the live layer
// reads it as one (lib/trees_read.wgsl). The coarse source plays no part: the depth of a plate does not change with the scale.

@group(0) @binding(2) var plate_depth: texture_2d_array<f32>;

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> PlateCell { return plate_corner(i, n); }

@fragment fn fs(v: PlateCell) -> @location(0) vec4f {
  let content = vec2i(PLATE_GUTTER);
  let last = vec2i(PLATE_GUTTER + PLATE_PX - 1);
  let texel = clamp(vec2i(floor(stored(v.fine) * f32(PLATE_SIDE))), content, last);
  return textureLoad(plate_depth, texel, i32(v.held.x + 0.5), 0);
}
