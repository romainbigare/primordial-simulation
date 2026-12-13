// The cells of the screen's composition (web/src/plate-compose.ts): one instance of the draw is one cell, a rectangle of the
// target with the part of a plate that fills it. The numbers of the cells are read from a small data texture by `textureLoad`
// (`PLATE_CELL_TEXELS` texels a cell, `PLATE_CELLS_ACROSS` cells a row, four floats a texel):
//   texel 0: the cell's rectangle on the target, px from its top-left corner: west, north, east, south.
//   texel 1: the part of the fine source's plate the rectangle shows, in the plate's content (0..1 across it): west, north, east, south.
//   texel 2: the same of the coarse source's plate.
//   texel 3: the fine source's layer, the coarse source's layer (of the plates' array), the weight of the coarse source, the edge source's layer.
//   texel 4: the edge source: its square of the plate's content (west, north, its side), and the sides of the cell that feather into it
//   (bits: west 1, north 2, east 4, south 8; none: 0).
// A plate holds its content `PLATE_PX` texels across with `PLATE_GUTTER` texels of the world beyond each edge.

@group(0) @binding(1) var plate_cells: texture_2d<f32>;

// The texels across a plate as it is stored: its content and a gutter on both sides.
const PLATE_SIDE = PLATE_PX + 2 * PLATE_GUTTER;

struct PlateCell {
  @builtin(position) pos: vec4f,
  // The point of the fine source's plate and of the coarse source's, in the plate's content (0..1 across it).
  @location(0) fine: vec2f,
  @location(1) coarse: vec2f,
  // The fine source's layer, the coarse source's layer and the coarse source's weight: the same over the whole cell.
  @location(2) @interpolate(flat) held: vec3f,
  // The point of the edge source's plate, its layer and the sides that feather into it (flat: whole number of the bits).
  @location(3) edge: vec2f,
  @location(4) @interpolate(flat) edge_held: vec2f,
  // The target px from the point to the cell's west, north, east and south sides.
  @location(5) sides: vec4f,
}

fn cell_texel(n: u32, k: i32) -> vec4f {
  return textureLoad(plate_cells, vec2i(i32(n % u32(PLATE_CELLS_ACROSS)) * PLATE_CELL_TEXELS + k, i32(n / u32(PLATE_CELLS_ACROSS))), 0);
}

// Corner `i` (of the strip's four) of cell `n`: placed from its rectangle, and the points of the two sources it reads there. Two cells
// that share an edge place it from the same two numbers, so no pixel lies between them or in both.
fn plate_corner(i: u32, n: u32) -> PlateCell {
  let corner = vec2f(f32(i & 1u), f32(i >> 1u));
  let rect = cell_texel(n, 0);
  let held = cell_texel(n, 3);
  let px = mix(rect.xy, rect.zw, corner);
  var v: PlateCell;
  v.pos = vec4f(2.0 * px.x / draw.size.x - 1.0, (1.0 - 2.0 * px.y / draw.size.y) * draw.flip, 0.0, 1.0);
  let fine = cell_texel(n, 1);
  let coarse = cell_texel(n, 2);
  v.fine = mix(fine.xy, fine.zw, corner);
  v.coarse = mix(coarse.xy, coarse.zw, corner);
  v.held = held.xyz;
  let edge = cell_texel(n, 4);
  v.edge = edge.xy + edge.z * corner;
  v.edge_held = vec2f(held.w, edge.w);
  v.sides = vec4f(px.x - rect.x, px.y - rect.y, rect.z - px.x, rect.w - px.y);
  return v;
}

// The point `uv` of a plate's content (0..1 across it) in the plate as it is stored, 0..1 across its content and gutter: a texel's
// centre lies half a texel in from its edge, so a read at the content's edge blends the gutter's texel and the first of the content alike
// for the plate and for the plate beside it.
fn stored(uv: vec2f) -> vec2f { return (vec2f(f32(PLATE_GUTTER)) + uv * f32(PLATE_PX)) / f32(PLATE_SIDE); }
