// The metres a pixel of the screen takes in the draw, which the bends are drawn by (`bends_shown`): each program that
// reads the ground sets it first (0: the bends the tiles hold, whole).
var<private> bends_e: f32 = 0.0;
// The share of the bends of wavelength `length` m drawn (`BEND_PX`).
fn bends_shown(length: f32) -> f32 {
  if (bends_e <= 0.0) { return 1.0; }
  return ease(BEND_PX.x * bends_e, BEND_PX.y * bends_e, length);
}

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

// A distance changes by at most the step taken (the distance to a set of lines is 1-Lipschitz), so the slope of a
// distance has length 1 at most. Where one of the four texels about a point holds none (`NO_LINE_M` away), their blend
// differs by far more than the texels' spacing, and the slope it gives is cut to that limit.
fn lipschitz(slope: vec2f) -> vec2f { return slope / max(length(slope), 1.0); }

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
  // The channel's signed distance blended across its line (exact for a straight one) over the texels that hold the
  // nearest texel's channel; its slope, and the distance itself.
  let raw = vec4f(c00.w, c10.w, c01.w, c11.w);
  let corner = select(0, 1, f.x > 0.5) + select(0, 2, f.y > 0.5);
  let held = same_line_of(raw, corner, texel);
  var sd = raw;
  let range = range_held(sd, held);
  let lo = range.x;
  let hi = range.y;
  if (lo < 0.0 && hi > 0.0 && hi - lo > SAME_LINE_TEXELS * texel) { sd = abs(sd); }
  let blended = blend_held(sd, held, f);
  let full = blended.x;
  let full_slope = blended.yz / texel;
  // The channel's sample of the texel nearest the point.
  let a4 = array<vec4f, 4>(textureLoad(areas, a, layer, 0), textureLoad(areas, vec2i(b.x, a.y), layer, 0), textureLoad(areas, vec2i(a.x, b.y), layer, 0), textureLoad(areas, b, layer, 0));
  let at4 = array<vec2i, 4>(a, vec2i(b.x, a.y), vec2i(a.x, b.y), b);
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
  // The line as far as its bends show at the draw's pixels (`bends_shown`): between the line the tiles hold, with its
  // bends whole, and the line without them.
  let both = c_hi < NO_LINE_M && hi < NO_LINE_M;
  let bent = select(1.0, bends_shown(bend_length_of(channel)), both);
  let signed = mix(calm, full, bent);
  let d_slope = sign(signed) * lipschitz(mix(calm_blend.yz / texel, full_slope, bent));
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
