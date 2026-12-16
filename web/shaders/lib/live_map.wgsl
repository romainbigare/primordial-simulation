// The tiles' third plane (web/src/ground-types.ts `PLANE_C`): of each texel that holds a channel, the sample of the nearest
// line of another channel (named as `areas` names its own, land_tile.wgsl `sample_of`; 0: none) and the distance to it, m
// (view/src/ground/channels.rs `others`). Read only where a point holds a channel near its line.
@group(0) @binding(24) var others: texture_2d_array<f32>;

// The other channel near the point at `at` (river.wgsl `joined`): its water's half width, m (on a straight reach at
// its mean flow this month: `land.reach.z` of the bed, `RIFFLE_WIDE` wider, rock_channel.wgsl `channel_of`), the
// distance to its line, m, the depth of its middle, m (`BED_MIDDLE`) and its bed's half width, m (`banks_of`); none (0)
// where no other channel is near. Each is blended over the four texels about the
// point as the channel's own signed distance is (land_tile.wgsl `read_tile`): over those that hold a line of another
// channel within `SAME_LINE_TEXELS` of the nearest texel's distance to it, each by its own sample's flow, so no value
// steps at a texel's edge.
fn other_of(at: vec2f) -> vec4f {
  let page = page_at(at);
  if (page.x < 0.0) { return vec4f(0.0); }
  let layer = i32(page.x);
  let t = textureLoad(tile_of, vec2i(layer, 0), 0);
  let texel = land.map.x / exp2(t.x - land.map.w);
  let q = at / texel - (t.yz * land.tiles.x - land.tiles.y) - 0.5;
  let i = vec2i(floor(q));
  let f = q - floor(q);
  let last = i32(textureDimensions(others).x) - 1;
  let at4 = array<vec2i, 4>(clamp(i, vec2i(0), vec2i(last)), clamp(i + vec2i(1, 0), vec2i(0), vec2i(last)), clamp(i + vec2i(0, 1), vec2i(0), vec2i(last)), clamp(i + 1, vec2i(0), vec2i(last)));
  let corner = select(0, 1, f.x > 0.5) + select(0, 2, f.y > 0.5);
  let w = vec4f((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
  let own = textureLoad(others, at4[corner], layer, 0);
  if (sample_of(at4[corner], t.x, t.yz, i32(own.x + 0.5)).x < 0) { return vec4f(0.0); }
  var sum = vec4f(0.0);
  var weight = 0.0;
  for (var n = 0; n < 4; n++) {
    let o = select(textureLoad(others, at4[n], layer, 0), own, n == corner);
    let s = sample_of(at4[n], t.x, t.yz, i32(o.x + 0.5));
    let qo = discharge_of(s);
    if (qo > 0.0 && abs(o.y - own.y) <= SAME_LINE_TEXELS * texel) {
      let bed = banks_of(qo);
      sum += w[n] * vec4f(min(bed * land.reach.z * (1.0 + RIFFLE_WIDE), bed), o.y, BED_MIDDLE * land.channel.z * pow(qo, land.channel.w), bed);
      weight += w[n];
    }
  }
  if (weight <= 0.0) { return vec4f(0.0); }
  return sum / weight;
}

// The colours a pixel mixes, each over the last by the share of the pixel it covers: its ground (`LAYER_GROUND`); where
// the edge of standing liquid crosses the pixel, the other side of it (`LAYER_EDGE`); then a channel's water
// (`LAYER_RIVER`). One loop draws all three, so the ground's colour (`ground_for`, the largest part of the program) is
// compiled once. A graphics card that runs both sides of every branch runs each layer's code at every pixel: so the
// layers are few (a channel's bars are part of the ground's).
const LAYER_GROUND = 0; const LAYER_EDGE = 1; const LAYER_RIVER = 2; const LAYERS = 3;

fn live_map(v: Varying) -> vec4f {
  // The pixel's place from its own pixel (not from the map's whole rectangle, whose steps a float shows at a
  // centimetre): its distance from the draw's origin, which fine detail is hashed from (draw.wgsl `lat`), and its place
  // in the world.
  pix_origin = earth.frame.xy;
  pix_local = earth.corner.xy + v.px * earth.frame.z;
  let at = pix_origin + pix_local;
  // Detail is chosen by the screen's pixel, so a picture drawn at fewer pixels is the same picture.
  let spots = land_spots(at, earth.frame.w);
  var c = Shaded(vec3f(0.0), 1.0, BARE);
  // What moves in the pixel (motion.wgsl): its share and the numbers of the layer that is most of it.
  var moving = Motion(vec4f(0.0), vec4f(0.0));
  var most = 0.0;
  var share_moving = 0.0;
  for (var k = LAYER_GROUND; k < rolled(LAYERS); k++) {
    var p = spots.dry;
    var share = 1.0;
    if (k == LAYER_EDGE) {
      share = select(0.0, select(1.0 - spots.pool, spots.pool, spots.dry.depth <= 0.0), spots.pool > 0.0 && spots.pool < 1.0);
      // (Where the liquid is a flood's sheet the edge is more of its water, not the bare ground: no line between it and a lake.)
      p.depth = select(FILM_M, select(0.0, spots.dry.depth, spots.dry.mud > 0.0), spots.dry.depth > 0.0);
    }
    if (k == LAYER_RIVER) { p = spots.wet; share = spots.share; }
    // (Under a channel's water that covers the whole pixel no other layer shows: none is coloured.)
    if (share <= 0.0 || (k != LAYER_RIVER && spots.share >= 1.0)) { continue; }
    let g = ground_for(p, k == LAYER_RIVER);
    var o: Shaded;
    motion_out = Motion(vec4f(0.0), vec4f(0.0));
    if (k == LAYER_RIVER) { o = river_on(p, g, spots.flow, spots.water, spots.down, spots.shaped); } else { o = colour_on(p, g); }
    c = Shaded(mix(c.rgb, o.rgb, share), mix(c.m, o.m, share), select(c.kind, o.kind, share > 0.5));
    share_moving = mix(share_moving, motion_out.a.x, share);
    if (motion_out.a.x * share >= most && motion_out.a.x > 0.0) { most = motion_out.a.x * share; moving = motion_out; }
  }
  motion_final = motion_told(moving, share_moving);
  var shown = 0.0;
  if (earth.view.x == 1.0) { shown = layer_at(at, spots.dry); }
  var rgb = in_view_of(c, shown);
  // In the Earth view the dry ground takes the shade of its steepness and of the heights toward the light, its tone,
  // the dark of its gullies' broad hollows and of its rills' floors, and of a channel's riparian strip.
  if (styled() && spots.dry.depth <= 0.0) {
    rgb *= dry_shade(spots.dry.slope, spots.horizon, spots.knob, spots.tone, spots.fold, spots.rill) * (1.0 - RIPARIAN_DARK * spots.damp);
  }
  // In the Earth view the world fades into the open sea towards its edges, as the page paints the sea beyond them.
  if (styled()) { rgb = mix(255.0 * earth.sea.rgb, rgb, edge_kept(at, earth.place.zw)); }
  // (The plate's alpha holds what the season changes of the texel: season.wgsl.)
  return season_at(clamp(rgb / 255.0, vec3f(0.0), vec3f(1.0)), v.px, spots);
}

// The texel of colour `rgb` at `px` with what the season changes of it (season.wgsl), in the Earth view on dry ground
// (no liquid stands over most of it, and no channel's water): where the far field's woody crowns cover most of it, their
// share; else the line its snow comes at and the snow's light there, shaded as the ground is. Nothing elsewhere.
fn season_at(rgb: vec3f, px: vec2f, spots: Spots) -> vec4f {
  let p = spots.dry;
  if (!styled() || p.depth > 0.0 || spots.pool >= 0.5 || spots.share >= 0.5) { return vec4f(rgb, no_season_byte()); }
  if (p.far >= LEAF_LEAST) { return vec4f(rgb, field_byte(p.far, px)); }
  return ground_texel(rgb, p.snow_line, snow_light_at(p) * dry_shade(p.slope, spots.horizon, spots.knob, spots.tone, spots.fold, spots.rill), px);
}
