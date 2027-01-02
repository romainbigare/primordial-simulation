// The cells of the screen's composition (web/src/plate-compose.ts): one instance of the draw is one cell, a rectangle of the
// target with the plates its pixels read. The numbers of the cells are read from a small data texture by `textureLoad`
// (`PLATE_CELL_TEXELS` texels a cell, `PLATE_CELLS_ACROSS` cells a row, four floats a texel):
//   texel 0: the cell's rectangle on the target, px from its top-left corner: west, north, east, south.
//   texel 1: the cell's place at the depth shown (column, row), and where its plate's corners lie in the field's lattice (column, row).
//   texel 2: the level its chain starts at and the zoom's level, both less the depth shown; the layers of chain entries 4 and 5.
//   texel 3: the layers of chain entries 0 to 3 (-1: none).
//   texel 4: the `k` of chain entries 0 to 3: how many levels coarser than the depth shown the plate is.
//   texel 5: the `k` of chain entries 4 and 5, and the squares across a cell at the depth shown.
//   texel 6: the layers of the water array of chain entries 0 to 3 (−1 for a dry plate); texel 7: those of entries 4 and 5.
// Chain entry `i` is the nearest resident plate at the whole depth `top - i`. A pixel's level is the field's lattice read bilinearly at its
// place (`FIELD_SUB` lattice steps across the cell), or the zoom's level if that is less: the plates at its floor and its ceiling are mixed.
// A plate holds its content `PLATE_PX` texels across with `PLATE_GUTTER` texels of the world beyond each edge.

@group(0) @binding(1) var plate_cells: texture_2d<f32>;
// The focus field's lattice: the level at each corner of its cells, less the depth shown, read bilinearly (one texel a corner).
@group(0) @binding(4) var plate_field: texture_2d<f32>;
@group(0) @binding(5) var plate_field_sampler: sampler;

// The texels across a plate as it is stored: its content and a gutter on both sides.
const PLATE_SIDE = PLATE_PX + 2 * PLATE_GUTTER;

struct PlateCell {
  @builtin(position) pos: vec4f,
  // The place in the cell, 0 to 1 across and down.
  @location(0) local: vec2f,
  // The cell's place (column, row) and its corner in the lattice (column, row): the same over the whole cell.
  @location(1) @interpolate(flat) place: vec4f,
  // The level the chain starts at and the zoom's level, less the depth shown.
  @location(2) @interpolate(flat) levels: vec2f,
  // The layers of the chain's entries 0 to 3 and their levels coarser than the depth shown; the same of entries 4 and 5.
  @location(3) @interpolate(flat) slots: vec4f,
  @location(4) @interpolate(flat) ks: vec4f,
  @location(5) @interpolate(flat) slots_deep: vec2f,
  @location(6) @interpolate(flat) ks_deep: vec2f,
  // The squares across a cell at the depth shown.
  @location(7) @interpolate(flat) squares: f32,
  // The layers of the water array of the chain's entries 0 to 3, and of 4 and 5.
  @location(8) @interpolate(flat) waters: vec4f,
  @location(9) @interpolate(flat) waters_deep: vec2f,
  // The width the snow's edge is eased over on the plates of the chain's entries 0 to 3, and of 4 and 5 (plates.wgsl; zero where the cell has no season).
  @location(10) @interpolate(flat) edges: vec4f,
  @location(11) @interpolate(flat) edges_deep: vec2f,
}

fn cell_texel(n: u32, k: i32) -> vec4f {
  return textureLoad(plate_cells, vec2i(i32(n % u32(PLATE_CELLS_ACROSS)) * PLATE_CELL_TEXELS + k, i32(n / u32(PLATE_CELLS_ACROSS))), 0);
}

// Corner `i` (of the strip's four) of cell `n`: placed from its rectangle. Two cells that share an edge place it from the same two numbers, so no pixel lies between them or in both.
fn plate_corner(i: u32, n: u32) -> PlateCell {
  let corner = vec2f(f32(i & 1u), f32(i >> 1u));
  let rect = cell_texel(n, 0);
  let px = mix(rect.xy, rect.zw, corner);
  var v: PlateCell;
  v.pos = vec4f(2.0 * px.x / draw.size.x - 1.0, (1.0 - 2.0 * px.y / draw.size.y) * draw.flip, 0.0, 1.0);
  v.local = corner;
  v.place = cell_texel(n, 1);
  let chain = cell_texel(n, 2);
  v.levels = chain.xy;
  v.slots = cell_texel(n, 3);
  v.ks = cell_texel(n, 4);
  v.slots_deep = chain.zw;
  let deep = cell_texel(n, 5);
  v.ks_deep = deep.xy;
  v.squares = deep.z;
  v.waters = cell_texel(n, 6);
  v.waters_deep = cell_texel(n, 7).xy;
  v.edges = vec4f(0.0);
  v.edges_deep = vec2f(0.0);
  return v;
}

// The pixel's level less the depth shown: the lattice read at its place, or the zoom's level where that is less.
fn plate_level(v: PlateCell) -> f32 {
  let at = (v.place.zw + v.local * f32(FIELD_SUB) + 0.5) / vec2f(textureDimensions(plate_field));
  return min(textureSampleLevel(plate_field, plate_field_sampler, at, 0.0).r, v.levels.y);
}

// How many levels below the chain's start the pixel's level is, 0 to `PLATE_CHAIN` - 1.
fn plate_below(v: PlateCell, level: f32) -> f32 { return clamp(v.levels.x - level, 0.0, f32(PLATE_CHAIN - 1)); }

fn chain_slot(v: PlateCell, i: i32) -> f32 { return select(v.slots[min(i, 3)], v.slots_deep[clamp(i - 4, 0, 1)], i > 3); }
fn chain_water(v: PlateCell, i: i32) -> f32 { return select(v.waters[min(i, 3)], v.waters_deep[clamp(i - 4, 0, 1)], i > 3); }
fn chain_edge(v: PlateCell, i: i32) -> f32 { return select(v.edges[min(i, 3)], v.edges_deep[clamp(i - 4, 0, 1)], i > 3); }
fn chain_k(v: PlateCell, i: i32) -> f32 { return select(v.ks[min(i, 3)], v.ks_deep[clamp(i - 4, 0, 1)], i > 3); }

// The point of the content of the plate of chain entry `i` that the pixel shows (0..1 across it).
fn chain_point(v: PlateCell, i: i32) -> vec2f {
  // A rounded exp2 followed by fract can send an entire boundary cell to
  // the opposite gutter. Split the integer tile index before adding local UV.
  let span = 1u << u32(chain_k(v, i));
  let child = vec2u(v.place.xy) & vec2u(span - 1u);
  return (vec2f(child) + v.local) / f32(span);
}

// The point `uv` of a plate's content (0..1 across it) in the plate as it is stored, 0..1 across its content and gutter: a texel's
// centre lies half a texel in from its edge, so a read at the content's edge blends the gutter's texel and the first of the content alike
// for the plate and for the plate beside it.
fn stored(uv: vec2f) -> vec2f { return (vec2f(f32(PLATE_GUTTER)) + uv * f32(PLATE_PX)) / f32(PLATE_SIDE); }
