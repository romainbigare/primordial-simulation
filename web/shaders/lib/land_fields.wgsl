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

// The level of pond `p` (-1: none), m, and its fetch, m: from the rows of the table under its planes, two ponds a
// texel (its level, its fetch); the level far below any ground for none (no body holds it, or the texel lies in no
// pond).
// Between the frames a pond's level and fetch blend; one that no body held (or holds) in the frame before (or latest)
// switches at the pond's own time (`between_label`).
fn pond_texel(p: i32) -> vec2f {
  let w = i32(land.map.y);
  let q = p / 2;
  let at = vec2i(q % w, PLANES * i32(land.map.z) + q / w);
  let cur = textureLoad(table, at, 0);
  let latest = select(cur.xy, cur.zw, p % 2 == 1);
  if (between_share() >= 1.0) { return latest; }
  let old = textureLoad(table, at + vec2i(0, between_table_rows()), 0);
  let prev = select(old.xy, old.zw, p % 2 == 1);
  if (prev.x <= -NO_LIQUID_M || latest.x <= -NO_LIQUID_M) { return select(prev, latest, between_share() >= between_switch_at(vec2i(p, 0))); }
  return mix(prev, latest, between_share());
}
fn pond_of(p: i32) -> vec2f { return select(pond_texel(p), vec2f(-NO_LIQUID_M, 0.0), p < 0); }

// The liquid in the soil at a point of wetness index `twi` of a cell whose pores hold `pore` m and `pores` m full, its
// index's level `c` (inside/shares.rs `soil_held`): departed from the mean by `soil_m` per unit of the index over the
// level, within none and full; even where the pores hold none or are full, or where the cell's liquid lies evenly (the
// table's level 0, view/src/table.rs: the laws found no level, `inside::WetGround::soil`).
fn soil_held(pore: f32, pores: f32, c: f32, twi: f32) -> f32 {
  if (pore <= 0.0 || pore >= pores || c == 0.0) { return pore; }
  return clamp(pore + land.soil.x * (twi - c), 0.0, pores);
}
