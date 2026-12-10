// The liquid in the soil at a point of wetness index `twi` of a cell whose pores hold `pore` m and `pores` m full, its
// index's level `c` (inside/shares.rs `soil_held`): departed from the mean by `soil_m` per unit of the index over the
// level, within none and full; even where the pores hold none or are full, or where the cell's liquid lies evenly (the
// table's level 0, view/src/table.rs: the laws found no level, `inside::WetGround::soil`).
fn soil_held(pore: f32, pores: f32, c: f32, twi: f32) -> f32 {
  if (pore <= 0.0 || pore >= pores || c == 0.0) { return pore; }
  return clamp(pore + land.soil.x * (twi - c), 0.0, pores);
}

// How saturated the ground at `at` is, 0..1 (TOPMODEL, Beven and Kirkby 1979): all of it in the water of a flowing
// channel, as wide as the channel law makes it on its discharge this month (the core's `inside::channel_share`: the
// flowing liquid is its table at the surface; rock_channel.wgsl `discharge_at`, the drawn channel's own), about its line as
// drawn; elsewhere where its wetness index (`Tiled.twi`) reaches the index of saturation of its cells (the core's
// `inside::wet_ground`), blended over the cells about it that hold land (a cell of liquid alone has none), so the wet
// ground's edge is a line of the index, along the valleys, not a ring about a wet cell; the edge is spread over
// `SATURATED_EDGE` of the index under it. The blend is the B-spline through the cells' centres (draw.wgsl `b_spline`),
// each cell's weight kept where it holds land and the sum divided by the weights kept: where all hold land, the
// B-spline of the levels. Its value and its change are smooth across the centres, as the edge is narrow in the index
// and would draw any crease of the level as a straight line along the cells' rows and columns. (The page draws that
// water about any channel line its tiles hold, the law only about those that drain a channel's source,
// `inside::drains_source`: below it the law's channels are under a metre wide.)
const SATURATED_EDGE = 0.5;
fn saturated_at(at: vec2f) -> f32 {
  return saturated_of(ground_at(at, false), at);
}
// The same of the ground `g` at `at` (`ground_at`), where it is read already.
fn saturated_of(g: Tiled, at: vec2f) -> f32 {
  let q = discharge_at(g, at);
  if (q > 0.0 && g.d <= 0.5 * land.channel.x * pow(q, land.channel.y)) { return 1.0; }
  let c = b_spline(at / land.map.x - 0.5);
  var level = 0.0;
  var weight = 0.0;
  for (var n = 0; n < B_TAPS; n++) {
    let s = cell(SOIL, b_texel(c, n));
    let w = select(0.0, b_weight(c, n), s.z > 0.0);
    level += w * s.w;
    weight += w;
  }
  if (weight <= 0.0) { return 0.0; }
  return smoothstep(-SATURATED_EDGE, 0.0, g.twi - level / weight);
}

// The share of a tent of half-width 1 that lies below t (a pixel's footprint across a line).
fn tent(x: f32) -> f32 {
  let t = clamp(x, -1.0, 1.0);
  return select(1.0 - (1.0 - t) * (1.0 - t) / 2.0, (1.0 + t) * (1.0 + t) / 2.0, t <= 0.0);
}

// The share of a kind whose roots need `need` m of loose ground that holds where `loose` m lies (the cover's own rule,
// `cover::stand::rooted`, with its number `land.soil.z`): none from that share of its need down, all from its need up.
// Bare bed holds no liquid in pores and nothing to anchor a tall plant; the need of each kind is its slot's
// (`Cover::need`, view/src/stands.rs). Where the loose depth changes by `spread` m across a pixel and that is more than
// the rule's own span, the edge is spread over it, as the share of water at a shore is (no speckle where the loose
// ground has fine patches).
fn rooted(loose: f32, need: f32, spread: f32) -> f32 {
  let none = land.soil.z;
  let middle = 0.5 * (1.0 + none) * need;
  let half = 0.5 * max((1.0 - none) * need, spread);
  return ease(middle - half, middle + half, loose);
}
