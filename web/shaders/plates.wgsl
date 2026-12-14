// uses: draw.wgsl plate_cells.wgsl
// The slow layer's plates (web/src/plate-compose.ts) on the screen, one instanced draw: each pixel is at a level (lib/plate_cells.wgsl `plate_level`: the
// focus field's, read bilinearly, so it is continuous over every cell's border and in time) and shows the plates at the level's floor and ceiling, each the
// nearest resident plate of its cell's chain, mixed by the level's fraction. Plates are read bilinearly inside their content and gutter, so cells meet on exact
// borders at any magnification. The colour is premultiplied by the draw's alpha (lib/draw.wgsl: a world change's fade draws the new composition over the old by it).

@group(0) @binding(2) var plate_colour: texture_2d_array<f32>;
@group(0) @binding(3) var plate_colour_sampler: sampler;

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> PlateCell { return plate_corner(i, n); }

// The colour of chain entry `i` of the cell at the pixel. (No mip levels: a plate is never shown much smaller.)
fn plate_at(v: PlateCell, i: i32) -> vec3f {
  return textureSampleLevel(plate_colour, plate_colour_sampler, stored(chain_point(v, i)), i32(chain_slot(v, i) + 0.5), 0.0).rgb;
}

@fragment fn fs(v: PlateCell) -> @location(0) vec4f {
  let below = plate_below(v, plate_level(v));
  let near = min(i32(floor(below)), PLATE_CHAIN - 2);
  let share = below - f32(near);
  var colour = plate_at(v, near);
  if (share > 0.0) { colour = mix(colour, plate_at(v, near + 1), share); }
  return vec4f(colour * draw.alpha, draw.alpha);
}
