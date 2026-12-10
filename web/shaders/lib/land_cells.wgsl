// Cell value `k` (a plane of the table) of the square at column and row c, the nearest on the map, between the frame
// before and the latest. Every number of the table is an amount and blends, but the sign of the ground's air fall
// (plane `GROUND`, third number: negative marks a sea's square, web/src/land.ts), a label that switches at the
// square's own time.
fn cell(k: i32, c: vec2i) -> vec4f {
  let n = vec2i(i32(land.map.y), i32(land.map.z));
  let q = clamp(c, vec2i(0), n - 1);
  let at = vec2i(q.x, k * n.y + q.y);
  let latest = textureLoad(table, at, 0);
  if (between_share() >= 1.0) { return latest; }
  let prev = textureLoad(table, at + vec2i(0, between_table_rows()), 0);
  var out = between_amount(prev, latest);
  if (k == GROUND && (prev.z < 0.0) != (latest.z < 0.0)) { out.z = between_label(prev.z, latest.z, q); }
  return out;
}

// The four squares about a point `s` squares from the map's corner, between whose centres it is blended, and its weight
// in each.
struct Corners { at: array<vec2i, 4>, w: vec4f }
fn corners(s: vec2f) -> Corners {
  let p = s - 0.5;
  let i = vec2i(floor(p));
  let f = p - floor(p);
  return Corners(array<vec2i, 4>(i, i + vec2i(1, 0), i + vec2i(0, 1), i + vec2i(1, 1)), vec4f((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y));
}
fn blended(k: i32, c: Corners) -> vec4f {
  return c.w.x * cell(k, c.at[0]) + c.w.y * cell(k, c.at[1]) + c.w.z * cell(k, c.at[2]) + c.w.w * cell(k, c.at[3]);
}

// Cell value `k` at a point `s` squares from the map's corner, through the squares' centres as a B-spline (draw.wgsl
// `b_spline`): smooth across their edges, where `blended` creases.
fn cells_smooth(k: i32, s: vec2f) -> vec4f {
  let c = b_spline(s - 0.5);
  var sum = vec4f(0.0);
  for (var n = 0; n < B_TAPS; n++) { sum += b_weight(c, n) * cell(k, b_texel(c, n)); }
  return sum;
}

// The layers the page names at `at`, m from the map's north-west corner: of its tile at the view's depth inside its
// window, else of its coarsest tile.
fn page_at(at: vec2f) -> vec4f {
  let window = textureLoad(pages, vec2i(0, 0), 0);
  let c = vec2i(floor(at / (land.map.x * land.tiles.x / exp2(land.tiles.z - land.map.w)))) - vec2i(window.xy);
  if (all(c >= vec2i(0)) && all(c < vec2i(window.zw))) { return textureLoad(pages, c + vec2i(0, 1), 0); }
  return coarse_page(at);
}
// The layers the page names at `at` of its coarsest tile.
fn coarse_page(at: vec2f) -> vec4f {
  let window = textureLoad(pages, vec2i(0, 0), 0);
  let coarse = textureLoad(pages, vec2i(1, 0), 0);
  let k = clamp(vec2i(floor(at / (land.map.x * land.tiles.x / exp2(coarse.x - land.map.w)))), vec2i(0), vec2i(coarse.yz) - 1);
  return textureLoad(pages, k + vec2i(0, 1 + i32(window.w)), 0);
}

// How fast the fall line turns at `at`, m from the map's north-west corner, radians a metre, on the ground of the
// coarsest tiles (their slope through the texels as a spline, `spline_of`, at the point and a half texel east and
// south of it: smooth, as the spline's slope is, where its curvature would step at each texel's edge): the turn over
// the scale of the squares, the same at every zoom and for the marks as for the ground; none before any tile came.
fn fall_turn(at: vec2f) -> f32 {
  let page = coarse_page(at);
  if (page.x < 0.0) { return 0.0; }
  let layer = i32(page.x);
  let t = textureLoad(tile_of, vec2i(layer, 0), 0);
  let texel = land.map.x / exp2(t.x - land.map.w);
  let none = array<vec4f, 4>(vec4f(0.0), vec4f(0.0), vec4f(0.0), vec4f(0.0));
  var n: array<vec2f, 3>;
  for (var k = 0; k < 3; k++) {
    let q = (at + 0.5 * texel * vec2f(f32(k == 1), f32(k == 2))) / texel - (t.yz * land.tiles.x - land.tiles.y) - 0.5;
    let s = spline_of(layer, vec2i(floor(q)), q - floor(q), none, false).yz;
    n[k] = s / max(length(s), 1e-9);
  }
  return length(vec2f(length(n[1] - n[0]), length(n[2] - n[0]))) / (0.5 * texel);
}

// The ground at `at` where no tile came yet: the cells' mean heights, flat.
fn flat_ground(at: vec2f) -> Tiled {
  return Tiled(blended(GROUND, corners(at / land.map.x)).x, vec2f(0.0), 0.0, NO_LIQUID_M, vec2f(0.0), vec2i(-1), NO_LIQUID_M, vec3f(-NO_LIQUID_M, 0.0, 0.0), NO_LIQUID_M, 0.0, 0.0, land.map.x);
}

// The ground at `at`, m from the map's north-west corner (`read_tile`, with `spline`): from the tile the page names
// there, fading in over the one before it; before any tile came, the cells' mean heights, flat.
fn ground_at(at: vec2f, spline: bool) -> Tiled {
  let page = page_at(at);
  if (page.x < 0.0) { return flat_ground(at); }
  let row = textureLoad(tile_of, vec2i(i32(page.x), 0), 0);
  let shown = with_moved(read_tile(i32(page.x), row, at, spline), i32(page.x), at);
  let came = row.w;
  let w = clamp((land.time.x - came) / land.time.y, 0.0, 1.0);
  if (w >= 1.0 || page.y < 0.0) { return shown; }
  let under = with_moved(read_tile(i32(page.y), textureLoad(tile_of, vec2i(i32(page.y), 0), 0), at, spline), i32(page.y), at);
  return Tiled(mix(under.h, shown.h, w), mix(under.slope, shown.slope, w), mix(under.twi, shown.twi, w), mix(under.d, shown.d, w), mix(under.d_slope, shown.d_slope, w), shown.channel, shown.ends, mix(under.water, shown.water, w), mix(under.sd, shown.sd, w), shown.along, shown.lean, shown.texel);
}

// The ground at `at` from its tile alone (`ground_at` without what edits moved since, and with no fade from the tile before
// it): for what reads no more of the flows (cover_patch.wgsl `patch_of`, herd_marks.wgsl).
fn tile_at(at: vec2f) -> Tiled {
  let page = page_at(at);
  if (page.x < 0.0) { return flat_ground(at); }
  return read_tile(i32(page.x), textureLoad(tile_of, vec2i(i32(page.x), 0), 0), at, false);
}

// The height of the ground at `at`, m, and its slope east and south, from its tile alone (`tile_at`).
fn tile_height_at(at: vec2f) -> vec3f {
  let t = tile_at(at);
  return vec3f(t.h, t.slope);
}

// How far edits moved the ground at `at` since the samples the page's ground is made of, m, through the samples'
// centres as a B-spline (draw.wgsl `b_spline`: no sample's square shows in the shading), and its slope east and south.
fn moved_at(at: vec2f) -> vec3f {
  let side = land.map.x * land.map.y / land.samples.x;
  let c = b_spline(at / side - 0.5);
  let last = vec2i(land.samples.xy) - 1;
  var m = vec3f(0.0);
  for (var n = 0; n < B_TAPS; n++) {
    let v = textureLoad(flows, clamp(b_texel(c, n), vec2i(0), last), 0).z;
    m += v * vec3f(b_weight(c, n), b_weight_slope(c, n));
  }
  return vec3f(m.x, m.yz / side);
}

// The slope east and south of the land's mean heights of the squares (the table's `VIEW` plane) through their centres as
// a B-spline at `at`, m from the map's north-west corner: the fall of the ground over kilometres, smooth, with none
// of the valleys and steps of the tiles' ground.
fn land_fall_at(at: vec2f) -> vec2f {
  let c = b_spline(at / land.map.x - 0.5);
  var s = vec2f(0.0);
  for (var n = 0; n < B_TAPS; n++) { s += cell(VIEW, b_texel(c, n)).w * b_weight_slope(c, n); }
  return s / land.map.x;
}

// The ground `t` of layer `layer` at `at`, with what edits moved since, where its tile is made of the samples they
// moved (a tile made since holds it).
fn with_moved(t: Tiled, layer: i32, at: vec2f) -> Tiled {
  if (textureLoad(tile_of, vec2i(layer, 1), 0).x <= 0.0) { return t; }
  var g = t;
  let m = moved_at(at);
  g.h += m.x;
  g.slope += m.yz;
  return g;
}
