// The sample texel `n` of the tile of depth `depth` at column and row `tile` names by `code` (view/src/ground/channels.rs
// `code`): the sample that holds the texel's centre, stepped along each axis; none (-1) for 0.
fn sample_of(n: vec2i, depth: f32, tile: vec2f, code: i32) -> vec2i {
  if (code <= 0) { return vec2i(-1); }
  let most = i32(land.tiles.w);
  let side = 2 * most + 1;
  let texel = vec2i(tile) * i32(land.tiles.x) - i32(land.tiles.y) + n;
  let own = vec2i(floor((vec2f(texel) + 0.5) * exp2(land.samples.z - depth)));
  return own + vec2i((code - 1) % side, (code - 1) / side) - most;
}

// The ponds the four texels `a4` (the areas' row of each) lie in: their highest level, the share of the point's weight
// `bilinear` on them, and the highest's fetch.
fn ponds_of_texels(a4: array<vec4f, 4>, bilinear: vec4f) -> vec3f {
  let ponds = vec4i(i32(a4[0].y + 0.5), i32(a4[1].y + 0.5), i32(a4[2].y + 0.5), i32(a4[3].y + 0.5)) - 1;
  var pond4 = array<vec2f, 4>();
  if (all(ponds == vec4i(ponds.x))) { let one = pond_of(ponds.x); pond4 = array<vec2f, 4>(one, one, one, one); }
  else { pond4 = array<vec2f, 4>(pond_of(ponds.x), pond_of(ponds.y), pond_of(ponds.z), pond_of(ponds.w)); }
  let levels = vec4f(pond4[0].x, pond4[1].x, pond4[2].x, pond4[3].x);
  let wet = select(vec4f(0.0), vec4f(1.0), ponds >= vec4i(0));
  let high = max(max(levels.x, levels.y), max(levels.z, levels.w));
  var highest = 0;
  for (var n = 1; n < 4; n++) { if (levels[n] > levels[0] && levels[n] >= high) { highest = n; } }
  return vec3f(high, dot(bilinear, wet), pond4[highest].y);
}

// Signed distances on one reach change by at most the distance between the texels. Keep pieces from that reach.
fn same_line_of(raw: vec4f, corner: i32, texel: f32) -> vec4f {
  return select(vec4f(0.0), vec4f(1.0), abs(raw - vec4f(raw[corner])) <= vec4f(SAME_LINE_TEXELS * texel));
}

// The distance of the point `p` (texels from the tile's first texel, the gutter's) to the piece `s` of a channel's line a texel holds
// (its two points, in the same texels: view/src/ground/segment.rs): x the distance, texels, signed by the side of the piece the point
// lies on as view/src/ground/channels/geometry.rs `to_segment` signs it (positive to the left of the piece from its first point to its
// second), yz the direction from the line's nearest point to the point (the slope of the unsigned distance).
// w is the share of the way along the piece.
fn segment_sd(s: vec4f, p: vec2f) -> vec4f {
  let d = s.zw - s.xy;
  let q = p - s.xy;
  let len = dot(d, d);
  let t = select(0.0, clamp(dot(q, d) / len, 0.0, 1.0), len > 0.0);
  let r = q - t * d;
  let dist = length(r);
  let side = select(-1.0, 1.0, d.x * q.y - d.y * q.x >= 0.0);
  return vec4f(side * dist, r / max(dist, 1e-6), t);
}

// The texel `n` of layer `layer`'s areas (the sample, the pond, both segment indices).
fn area_at(n: vec2i, layer: i32) -> vec4f { return textureLoad(areas, n, layer, 0); }

// Each piece index is stored as the bits of a normal half. Zero means no segment.
fn piece_index(v: f32) -> u32 {
  return select(0u, (bitcast<u32>(v) >> 13u) - (112u << 10u) - 0x3ffu, v > 0.0);
}

// Three RGBA texels per piece in the list below the area plane. Pieces can cross a row.
fn piece_word(place: u32, layer: i32, word: i32) -> vec4f {
  let side = i32(textureDimensions(areas).x);
  let at = 3 * i32(place - 1u) + word;
  return textureLoad(areas, vec2i(at % side, side + at / side), layer, 0);
}

fn piece_of(place: u32, layer: i32) -> vec4f {
  let a = piece_word(place, layer, 0);
  let b = piece_word(place, layer, 1);
  return vec4f(a.x + a.y, a.z + a.w, b.x + b.y, b.z + b.w);
}

// Both slots read the same downstream distance, bend and direction for a point on a given segment.
// Project once, then fetch the extra word for the closest piece only.
struct SegmentHit { distance: vec3f, down: vec2f, stretch: vec2f }
fn on_piece(layer: i32, place: u32, hit: vec4f, down: vec2f, texel: f32) -> SegmentHit {
  let v = piece_word(place, layer, 2);
  let stretch = vec2f(v.x + v.y * hit.w, mix(v.z, v.w, hit.w));
  return SegmentHit(vec3f(hit.x * texel, hit.yz), down / max(length(down), 1e-6), stretch);
}

// Of the four surrounding texels, try each distinct piece once. At a junction, never borrow a piece
// of the other line merely because its centre distance happens to be close.
fn line_at(layer: i32, a4: array<vec4f, 4>, held: vec4f, pt: vec2f, texel: f32, t: vec3f, channel: vec2i, corner: i32) -> SegmentHit {
  var best = vec4f(NO_LINE_M * 2.0, 0.0, 0.0, 0.0);
  var down = vec2f(0.0);
  var winner = 0u;
  var seen = vec4u(0u);
  for (var n = 0; n < 4; n++) {
    if (held[n] == 0.0) { continue; }
    let place = piece_index(a4[n].z);
    if (place == 0u || any(seen == vec4u(place))) { continue; }
    if (n != corner && (a4[corner].w > 0.0 || a4[n].w > 0.0)) {
      // Codes are relative to each texel. Equal codes across a sample boundary can name different lines.
      let cell = vec2i(floor(pt - 0.5)) + vec2i(n % 2, n / 2);
      if (any(sample_of(cell, t.x, t.yz, i32(a4[n].x + 0.5)) != channel)) { continue; }
    }
    seen[n] = place;
    let piece = piece_of(place, layer);
    let m = segment_sd(piece, pt);
    if (abs(m.x) < abs(best.x)) {
      best = m;
      down = piece.zw - piece.xy;
      winner = place;
    }
  }
  if (winner == 0u) { return SegmentHit(vec3f(NO_LINE_M * 2.0, 0.0, 0.0), vec2f(0.0), vec2f(0.0)); }
  return on_piece(layer, winner, best, down, texel);
}

// The ground of layer `layer` at `at`, m from the map's north-west corner, blended between the texels' centres (its
// slope that blend's); with `spline`, its height and slope through them as a Catmull-Rom spline (so light on a slope
// drawn over many pixels a texel shows no creases). `t` is the page's resident depth and origin.
fn read_tile(layer: i32, t: vec3f, at: vec2f, spline: bool) -> Tiled {
  let texel = land.map.x / exp2(t.x - land.map.w);
  let q = at / texel - (t.yz * land.tiles.x - land.tiles.y) - 0.5;
  let i = vec2i(floor(q));
  let f = q - floor(q);
  let last = i32(textureDimensions(atlas).x) - 1;
  let a = clamp(i, vec2i(0), vec2i(last));
  let b = clamp(i + 1, vec2i(0), vec2i(last));
  let c00 = textureLoad(atlas, a, layer, 0);
  let c10 = textureLoad(atlas, vec2i(b.x, a.y), layer, 0);
  let c01 = textureLoad(atlas, vec2i(a.x, b.y), layer, 0);
  let c11 = textureLoad(atlas, b, layer, 0);
  let top = mix(c00, c10, f.x);
  let bottom = mix(c01, c11, f.x);
  let o = mix(top, bottom, f.y);
  // The channel's signed distance to its line at the point (`line_at`, over the texels that hold the nearest texel's channel),
  // and the unsigned distance's slope.
  let raw = vec4f(c00.w, c10.w, c01.w, c11.w);
  let corner = select(0, 1, f.x > 0.5) + select(0, 2, f.y > 0.5);
  let held = same_line_of(raw, corner, texel);
  let at4 = array<vec2i, 4>(a, vec2i(b.x, a.y), vec2i(a.x, b.y), b);
  let a4 = array<vec4f, 4>(area_at(a, layer), area_at(at4[1], layer), area_at(at4[2], layer), area_at(b, layer));
  let channel = sample_of(at4[corner], t.x, t.yz, i32(a4[corner].x + 0.5));
  let nearest = line_at(layer, a4, held, q + 0.5, texel, t, channel, corner);
  let found = abs(nearest.distance.x) < NO_LINE_M;
  let signed = select(raw[corner], nearest.distance.x, found);
  let d_slope = nearest.distance.yz;
  let second = vec4f(q + 0.5, a4[corner].w, f32(layer));
  let bilinear = vec4f((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
  let water = ponds_of_texels(a4, bilinear);
  let stretch = nearest.stretch;
  // Without the spline, the slope of the heights blended between the four texels.
  let h4 = vec4f(c00.x + c00.y, c10.x + c10.y, c01.x + c01.y, c11.x + c11.y);
  let plain_slope = vec2f(mix(h4.y - h4.x, h4.w - h4.z, f.y), mix(h4.z - h4.x, h4.w - h4.y, f.x)) / texel;
  if (!spline) { return Tiled(o.x + o.y, plain_slope, o.z, abs(signed), d_slope, channel, second, water, signed, stretch.x, stretch.y, texel, nearest.down); }
  // (The four texels about the point were read above.)
  let h = spline_of(layer, i, f, array<vec4f, 4>(c00, c10, c01, c11), true);
  return Tiled(h.x, h.yz / texel, o.z, abs(signed), d_slope, channel, second, water, signed, stretch.x, stretch.y, texel, nearest.down);
}

// The height of layer `layer` of the tiles through its texels from `i` - 1 to `i` + 2 along each axis as a Catmull-Rom
// spline at `f` (0..1) past texel `i`, m, and its change a texel east and south; the four texels about the point given
// as `inner` where `read` (else read here).
fn spline_of(layer: i32, i: vec2i, f: vec2f, inner: array<vec4f, 4>, read: bool) -> vec3f {
  let last = i32(textureDimensions(atlas).x) - 1;
  let w = catmull_rom(f);
  let dw = catmull_rom_slope(f);
  var h = vec3f(0.0);
  for (var y = 0; y < 4; y++) {
    for (var x = 0; x < 4; x++) {
      var c: vec4f;
      if (read && x >= 1 && x <= 2 && y >= 1 && y <= 2) { c = inner[(x - 1) + 2 * (y - 1)]; }
      else { c = textureLoad(atlas, clamp(i + vec2i(x - 1, y - 1), vec2i(0), vec2i(last)), layer, 0); }
      let v = c.x + c.y;
      h += v * vec3f(w[x].x * w[y].y, dw[x].x * w[y].y, w[x].x * dw[y].y);
    }
  }
  return h;
}
