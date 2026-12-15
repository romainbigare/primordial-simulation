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

// The place along the channel: the nearest texel's (`corner`), blended with those of the others that hold the same
// stretch of the line (their places taken the short way round the length they are kept modulo).
// (In a draw from afar (draw.wgsl `least_e`), where no bed's shape shows, `shaped` is false: the nearest texel's as it
// is, and no swing.)
fn along_of_texels(a4: array<vec4f, 4>, corner: i32, bilinear: vec4f, texel: f32, shaped: bool) -> f32 {
  let own = a4[corner].z;
  var along = own;
  if (shaped) {
    var line = vec2f(0.0);
    for (var n = 0; n < 4; n++) {
      let step = a4[n].z - own - land.reach.x * round((a4[n].z - own) / land.reach.x);
      if (abs(step) <= SAME_STRETCH_TEXELS * texel) { line += bilinear[n] * vec2f(step, 1.0); }
    }
    along = own + line.x / line.y;
  }
  return along;
}

// Of the four texels about a point, those that hold the line of the nearest texel `corner`'s channel: 1 each, 0 where
// a texel holds the line of another channel, whose distance differs from the nearest's by more than a step between the
// texels can (`SAME_LINE_TEXELS`; the distance to a line is 1-Lipschitz). A texel that holds no line (`NO_LINE_M` away)
// stays, so a channel's end fades as it did.
fn same_line_of(raw: vec4f, corner: i32, texel: f32) -> vec4f {
  let near = raw[corner];
  let apart = (abs(raw - vec4f(near)) > vec4f(SAME_LINE_TEXELS * texel)) & (raw < vec4f(NO_LINE_M)) & vec4(near < NO_LINE_M);
  return select(vec4f(1.0), vec4f(0.0), apart);
}

// The lowest and the highest of the values `v` of the four texels that are `held`.
fn range_held(v: vec4f, held: vec4f) -> vec2f {
  let low = select(vec4f(1e30), v, held > vec4f(0.0));
  let high = select(vec4f(-1e30), v, held > vec4f(0.0));
  return vec2f(min(min(low.x, low.y), min(low.z, low.w)), max(max(high.x, high.y), max(high.z, high.w)));
}

// The values `v` of the four texels blended over those `held` (`same_line_of`) by their bilinear shares at `f`, and its
// slopes across the texels east and south (per texel): x the value, yz the slopes.
fn blend_held(v: vec4f, held: vec4f, f: vec2f) -> vec3f {
  let share = vec4f((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y) * held;
  let east = vec4f(-(1.0 - f.y), 1.0 - f.y, -f.y, f.y) * held;
  let south = vec4f(-(1.0 - f.x), -f.x, 1.0 - f.x, f.x) * held;
  let all = dot(share, vec4f(1.0));
  let value = dot(share, v) / all;
  return vec3f(value, (dot(east, v) - value * dot(east, vec4f(1.0))) / all, (dot(south, v) - value * dot(south, vec4f(1.0))) / all);
}

// The distance of the point `p` (texels from the tile's first texel, the gutter's) to the piece `s` of a channel's line a texel holds
// (its two points, in the same texels: view/src/ground/segment.rs): x the distance, texels, signed by the side of the piece the point
// lies on as view/src/ground/channels/geometry.rs `to_segment` signs it (positive to the left of the piece from its first point to its
// second), yz the direction from the line's nearest point to the point (the slope of the unsigned distance).
fn segment_sd(s: vec4f, p: vec2f) -> vec3f {
  let d = s.zw - s.xy;
  let q = p - s.xy;
  let len = dot(d, d);
  let t = select(0.0, clamp(dot(q, d) / len, 0.0, 1.0), len > 0.0);
  let r = q - t * d;
  let dist = length(r);
  let side = select(-1.0, 1.0, d.x * q.y - d.y * q.x >= 0.0);
  return vec3f(side * dist, r / max(dist, 1e-6));
}

// The texel `n` of layer `layer`'s areas (the sample, the pond, the place along, the calm distance).
fn area_at(n: vec2i, layer: i32) -> vec4f { return textureLoad(areas, n, layer, 0); }

// The place in the tile's list of the piece of line the texel `n` of layer `layer` holds its distance to, 1 and up (0: none). Under the
// areas' texels lie the places of the texels, four to a texel in the texels' order, each the bits of a normal 16-bit float, 0x0400 for
// the first piece (a float read from the texture is a plain number, whose 32-bit bits hold the 16 of the half: the exponent less the
// difference of the two biases, and the fraction shifted).
fn piece_place(n: vec2i, layer: i32) -> u32 {
  let side = i32(textureDimensions(areas).x);
  let at = n.y * side + n.x;
  let v = textureLoad(areas, vec2i((at / 4) % side, side + (at / 4) / side), layer, 0)[at % 4];
  return select(0u, (bitcast<u32>(v) >> 13u) - (112u << 10u) - 0x3ffu, v > 0.0);
}

// The piece of line at place `place` (`piece_place`) of layer `layer`'s list, which lies under the places: two texels, its points' x, y
// each the sum of two numbers. xyzw: the first point, then the second, in texels from the tile's first texel.
fn piece_of(place: u32, layer: i32) -> vec4f {
  let side = i32(textureDimensions(areas).x);
  let at = side * side / 4 + 2 * i32(place - 1u);
  let first = vec2i(at % side, side + at / side);
  let a = textureLoad(areas, first, layer, 0);
  let b = textureLoad(areas, first + vec2i(1, 0), layer, 0);
  return vec4f(a.x + a.y, a.z + a.w, b.x + b.y, b.z + b.w);
}

// The signed distance at the point `pt` (texels from the tile's first texel; its texel `f` past the first of the four texels `at4`, `texel` m
// wide) to the channel's line, the least of its distances to the pieces of line the `held` texels (`same_line_of`) hold, m, and the
// direction from the nearest point (the unsigned distance's slope): the one line the tile holds, as near as the pieces it stores show it
// at the point itself, whatever the texels' size. Each piece is part of the line, so the point is never read nearer to the line than it
// is. xyz as `segment_sd` in m; x is `NO_LINE_M` and more where no held texel holds a line.
fn line_at(layer: i32, at4: array<vec2i, 4>, held: vec4f, pt: vec2f, texel: f32) -> vec3f {
  var best = vec3f(NO_LINE_M * 2.0, 0.0, 0.0);
  // (The texels about a point mostly hold one piece: it is read once.)
  var seen = vec4u(0u);
  for (var n = 0; n < 4; n++) {
    if (held[n] > 0.0) {
      let place = piece_place(at4[n], layer);
      if (place > 0u && !any(seen == vec4u(place))) {
        seen[n] = place;
        let m = segment_sd(piece_of(place, layer), pt);
        if (abs(m.x) * texel < abs(best.x)) { best = vec3f(m.x * texel, m.yz); }
      }
    }
  }
  return best;
}

// The ground of layer `layer` at `at`, m from the map's north-west corner, blended between the texels' centres (its
// slope that blend's); with `spline`, its height and slope through them as a Catmull-Rom spline (so light on a slope
// drawn over many pixels a texel shows no creases). `t` is the layer's row of `tile_of`.
fn read_tile(layer: i32, t: vec4f, at: vec2f, spline: bool) -> Tiled {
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
  let hi = range_held(raw, held).y;
  let at4 = array<vec2i, 4>(a, vec2i(b.x, a.y), vec2i(a.x, b.y), b);
  let a4 = array<vec4f, 4>(area_at(a, layer), area_at(at4[1], layer), area_at(at4[2], layer), area_at(b, layer));
  let nearest = line_at(layer, at4, held, q + 0.5, texel);
  let found = abs(nearest.x) < NO_LINE_M;
  // (Where no held texel holds a line: their blend, far.)
  let signed = select(blend_held(raw, held, f).x, nearest.x, found);
  let d_slope = select(vec2f(0.0), nearest.yz, found);
  // The channel's sample of the texel nearest the point.
  let channel = sample_of(at4[corner], t.x, t.yz, i32(a4[corner].x + 0.5));
  let ends = max(abs(raw[corner]) - HALF_DIAGONAL * texel, 0.0);
  let bilinear = vec4f((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
  let water = ponds_of_texels(a4, bilinear);
  let shaped = !unseen(BED_VARY * BED_MOST_M);
  let along = along_of_texels(a4, corner, bilinear, texel, shaped);
  // The line without its bends, blended as the line's own; the line stands off it by the difference of the two
  // signed distances (exact where they run side by side): its swing in its bend.
  var cd = vec4f(a4[0].w, a4[1].w, a4[2].w, a4[3].w);
  let c_range = range_held(cd, held);
  let c_hi = c_range.y;
  if (c_range.x < 0.0 && c_hi > 0.0 && c_hi - c_range.x > SAME_LINE_TEXELS * texel) { cd = abs(cd); }
  let calm_blend = blend_held(cd, held, f);
  let calm = calm_blend.x;
  // The line as the tiles hold it, with the bends its texels show; the lean is its swing off the line without them.
  let both = c_hi < NO_LINE_M && hi < NO_LINE_M;
  let lean = select(0.0, calm - signed, shaped && both);
  // Without the spline, the slope of the heights blended between the four texels.
  let h4 = vec4f(c00.x + c00.y, c10.x + c10.y, c01.x + c01.y, c11.x + c11.y);
  let plain_slope = vec2f(mix(h4.y - h4.x, h4.w - h4.z, f.y), mix(h4.z - h4.x, h4.w - h4.y, f.x)) / texel;
  if (!spline) { return Tiled(o.x + o.y, plain_slope, o.z, abs(signed), d_slope, channel, ends, water, signed, along, lean, texel); }
  // (The four texels about the point were read above.)
  let h = spline_of(layer, i, f, array<vec4f, 4>(c00, c10, c01, c11), true);
  return Tiled(h.x, h.yz / texel, o.z, abs(signed), d_slope, channel, ends, water, signed, along, lean, texel);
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
