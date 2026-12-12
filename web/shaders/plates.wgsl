// uses: draw.wgsl plate_cells.wgsl
// The slow layer's plates (web/src/plate-compose.ts) on the screen, one instanced draw: each cell shows the part of the plate it
// stands for (its fine source), mixed with the part of a coarser plate (its coarse source) by a weight that follows the zoom. Plates
// are read bilinearly inside their content and gutter, so cells meet on exact borders at any magnification: no soft edge, no fade
// towards an edge. The colour is premultiplied by the draw's alpha (lib/draw.wgsl: a world change's fade draws the new composition
// over the old by it).

@group(0) @binding(2) var plate_colour: texture_2d_array<f32>;
@group(0) @binding(3) var plate_colour_sampler: sampler;

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> PlateCell { return plate_corner(i, n); }

// The colour of layer `layer` of the plates' array at the point `uv` of its content. (No mip levels: a plate is never shown much smaller.)
fn plate_at(uv: vec2f, layer: f32) -> vec3f {
  return textureSampleLevel(plate_colour, plate_colour_sampler, stored(uv), i32(layer + 0.5), 0.0).rgb;
}

@fragment fn fs(v: PlateCell) -> @location(0) vec4f {
  var colour = plate_at(v.fine, v.held.x);
  if (v.held.z > 0.0) { colour = mix(colour, plate_at(v.coarse, v.held.y), v.held.z); }
  return vec4f(colour * draw.alpha, draw.alpha);
}
