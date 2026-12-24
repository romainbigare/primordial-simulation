// The flows of sample `s` (a texel of the flows' texture, clamped to the samples): what runs through it, m³/s, what its
// channel's liquid carries, g/m³, and what the plumes carry there, g/m³ (the third number, how far edits moved the
// ground, is the latest's alone: land_cells.wgsl `moved_at`), between the frame before and the latest: amounts, which blend.
fn flows_of(s: vec2i) -> vec4f {
  let at = clamp(s, vec2i(0), vec2i(land.samples.xy) - 1);
  let latest = textureLoad(flows, at, 0);
  if (between_flow_share() >= 1.0) { return latest; }
  return mix(textureLoad(flows, at + vec2i(0, i32(land.samples.y)), 0), latest, between_flow_share());
}
// What a flood left on sample `s` (clamped to the samples): its depth, m, its debris, kg/m², its maximum depth, m, and its mark,
// between the frame before and the latest: amounts, which blend (a flood that comes deepens from none, one that goes
// shallows to none).
fn flood_of(s: vec2i) -> vec4f {
  let at = clamp(s, vec2i(0), vec2i(land.samples.xy) - 1);
  let latest = textureLoad(flood_tex, at, 0);
  if (between_flow_share() >= 1.0) { return latest; }
  return mix(textureLoad(flood_tex, at + vec2i(0, i32(land.samples.y)), 0), latest, between_flow_share());
}

// What runs through sample `s` (-1: none), m³/s.
fn discharge_of(s: vec2i) -> f32 {
  if (s.x < 0) { return 0.0; }
  return flows_of(s).x;
}
// What the channel's liquid of sample `s` (-1: none) carries, g/m³.
fn load_of(s: vec2i) -> f32 {
  if (s.x < 0) { return 0.0; }
  return flows_of(s).y;
}
// What the standing liquid at `at`, m from the map's north-west corner, carries, g/m³: the plumes' load of the samples
// (web/src/land.ts) through their centres as a B-spline (draw.wgsl `b_spline`), so no sample's square shows in a
// plume. A channel's load is not read here: it would spread from the samples of the shore into the body.
fn plume_at(at: vec2f) -> f32 {
  let c = b_spline(at / (land.map.x * land.map.yz) * land.samples.xy - 0.5);
  var sum = 0.0;
  for (var n = 0; n < B_TAPS; n++) { sum += b_weight(c, n) * flows_of(b_texel(c, n)).w; }
  return sum;
}

// What a flood left at `at`, m from the map's north-west corner: the depth its liquid stands over the ground there, m, the
// debris it laid, kg/m² (tape: wasm/src/lib.rs `flood`, web/src/land-flows.ts `makeFlood`), maximum depth, m, and its mark, 0..1 (the share of the samples
// about the point it stood over), the samples' through their centres as a B-spline (draw.wgsl `b_spline`), so no
// sample's square shows and no pond is round by a sample's reach.
fn flood_at(at: vec2f) -> vec4f {
  let c = b_spline(at / (land.map.x * land.map.yz) * land.samples.xy - 0.5);
  var sum = vec4f(0.0);
  for (var n = 0; n < B_TAPS; n++) { sum += b_weight(c, n) * flood_of(b_texel(c, n)); }
  return sum;
}

// The height of the coarsest tile's ground at `at`, m, blended between its texels (the ground the samples are made of).
fn coarse_height(at: vec2f) -> f32 { return coarse_ground(at).x; }
// That height, m, and the slope of the blend east and south.
fn coarse_ground(at: vec2f) -> vec3f {
  let page = coarse_page(at);
  if (page.x < 0.0) { return vec3f(blended(GROUND, corners(at / land.map.x)).x, 0.0, 0.0); }
  let layer = i32(page.x);
  let t = textureLoad(tile_of, vec2i(layer, 0), 0);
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
  let h = vec4f(c00.x + c00.y, c10.x + c10.y, c01.x + c01.y, c11.x + c11.y);
  let top = mix(h.x, h.y, f.x);
  let bottom = mix(h.z, h.w, f.x);
  return vec3f(mix(top, bottom, f.y), mix(h.y - h.x, h.w - h.z, f.y) / texel, (bottom - top) / texel);
}

// The surface a flood's water stood at over `at`, m, the depth it stood there blended from the samples, m, and the share
// of the point the flooded samples hold, 0..1 (none: level `-NO_LIQUID_M`): the mean over the flooded samples about the
// point (through their centres as a B-spline, draw.wgsl `b_spline`) of each one's ground (the coarsest tile's height at its
// centre) plus its depth. The water's surface is level where its ground is not: the page sets it against the fine ground,
// so the shore follows every bump and hollow, not the samples' squares.
fn flood_level(at: vec2f) -> vec3f {
  let side = land.map.x * land.map.yz / land.samples.xy;
  let c = b_spline(at / side - 0.5);
  let last = vec2i(land.samples.xy) - 1;
  var sum = vec3f(0.0);
  for (var n = 0; n < B_TAPS; n++) {
    let s = clamp(b_texel(c, n), vec2i(0), last);
    let depth = flood_of(s).x;
    if (depth > 0.0) {
      let w = b_weight(c, n);
      sum += w * vec3f(coarse_height((vec2f(s) + 0.5) * side) + depth, depth, 1.0);
    }
  }
  if (sum.z <= 0.0) { return vec3f(-NO_LIQUID_M, 0.0, 0.0); }
  return vec3f(sum.x / sum.z, sum.y, sum.z);
}
