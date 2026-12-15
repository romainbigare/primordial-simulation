// uses: draw.wgsl plate_cells.wgsl
// The trees' depth (lib/live_depth.wgsl) of the screen's cells (web/src/plate-compose.ts `trees`): each pixel writes the bytes of the depth plate of the chain entry
// nearest its level (lib/plate_cells.wgsl `plate_level`), the nearest texel of the plate and never a blend of two: a depth is a number, and the live layer reads it as
// one (lib/trees_read.wgsl).

@group(0) @binding(2) var plate_depth: texture_2d_array<f32>;

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> PlateCell { return plate_corner(i, n); }

@fragment fn fs(v: PlateCell) -> @location(0) vec4f {
  let entry = i32(floor(plate_below(v, plate_level(v)) + 0.5));
  let content = vec2i(PLATE_GUTTER);
  let last = vec2i(PLATE_GUTTER + PLATE_PX - 1);
  let texel = clamp(vec2i(floor(stored(chain_point(v, entry)) * f32(PLATE_SIDE))), content, last);
  return textureLoad(plate_depth, texel, i32(chain_slot(v, entry) + 0.5), 0);
}
