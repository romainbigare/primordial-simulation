// The channels the ground holds (a part of the ground program, land.wgsl `part rivers`: its twin is no_rivers_on.wgsl, which the
// plates whose tiles hold no channel are drawn with): the channel through a point, its bed, its banks, its water and the
// colour of its water.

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

// The channel's bed through a point of ground `g` seen at `e` m a pixel, of the discharge and banks `lc` says, `mouth` of the way through
// the band of shallows of the liquid it runs into (rock_channel.wgsl `channel_of`); none past the channel's reach (river_spots.wgsl `rivers_reach`).
fn land_bed(g: Tiled, lc: LandChannel, mouth: f32, e: f32) -> Channel {
  if (g.d > rivers_reach(lc.q, e, g.texel)) { return Channel(0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 1.0, 0.0); }
  return channel_of(g, lc.q, lc.banks, mouth);
}

fn land_channel(at: vec2f, e: f32, lg: LandGround) -> LandChannel {
  // Its channel: what runs through it and the largest stone it moves, each grown evenly along it (rock.wgsl
  // `next_along`).
  var q = discharge_through(lg.reach);
  // (Its change across a pixel taken the short way round the length the place along is kept modulo.)
  let grows = vec2f(dpdx(lg.g.along), rows_down() * dpdy(lg.g.along));
  let grows_short = grows - land.reach.x * round(grows / land.reach.x);
  var next = Next(lg.reach, 0.0);
  // (Most points that hold a channel lie far from its line, in its reach alone: there its own sample's discharge says
  // enough, and what grows along it, its stones and its neighbour's are read within `CHANNEL_NEAR` of its line.)
  var banks = banks_of(q);
  let near = lg.g.d < max(CHANNEL_NEAR * banks, line_most(e)) + 2.0 * e;
  if (near) {
    next = next_along(lg.reach, at);
    q = mix(q, discharge_through(next.s), next.share);
    banks = banks_of(q);
  }
  return LandChannel(q, banks, near, next, grows_short);
}


// The spots of a point (`out`) with its channel's marks on them: the damp of its riparian strip, the height over the water of its banks,
// and where it is drawn its water, bars and banks (river_spots.wgsl).
fn rivers_on(out0: Spots, lg: LandGround, lc: LandChannel, w: LandWater, shore_over: f32, stones: Stones, at: vec2f, e: f32) -> Spots {
  var out = out0;
  let g = lg.g;
  let ch = w.ch;
  if (out.dry.depth <= 0.0) { out.damp = riparian(g, ch, line_of(lc.q, e), e); }
  // A channel is drawn on the land and through the band of shallows of the liquid it runs into, no farther.
  if (ch.water <= 0.0 || w.mouth >= 1.0) { return out; }
  if (out.dry.depth <= 0.0) { out.dry.over = shore_over; }
  if (!lc.near) { return out; }
  var r = river_spots(out, g, ch, lc.q, stones.moved, stones.fall, lc.grows_short, line_of(lc.q, e), w.mouth, other_of(at));
  // A channel's water carries its sample's load, grown along it as its discharge is.
  r.wet.load = max(mix(load_of(lg.reach), load_of(lc.next.s), lc.next.share), land.reach.w * out.dry.mud);
  return r;
}

// The colour of a channel's water over ground `g` (river_water.wgsl `river_on`).
fn river_colour(p: Spot, g: Ground, flow: vec3f, w: vec2f, down: vec2f, shaped: f32) -> Shaded { return river_on(p, g, flow, w, down, shaped); }
