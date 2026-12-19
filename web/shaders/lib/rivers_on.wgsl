// The channels the ground holds (a part of the ground program, land.wgsl `part rivers`: its twin is no_rivers_on.wgsl, which the
// plates whose tiles hold no channel are drawn with): the channel through a point, its bed, its banks, its water and the
// colour of its water.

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
  return LandChannel(q, banks, near, next);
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
  var r = river_spots(out, g, ch, lc.q, stones.moved, stones.fall, line_of(lc.q, e), w.mouth, other_of(at));
  // A channel's water carries its sample's load, grown along it as its discharge is.
  r.wet.load = max(mix(load_of(lg.reach), load_of(lc.next.s), lc.next.share), land.reach.w * out.dry.mud);
  return r;
}

// The colour of a channel's water over ground `g` (river_water.wgsl `river_on`).
fn river_colour(p: Spot, g: Ground, flow: vec3f, w: vec2f, down: vec2f, shaped: f32) -> Shaded { return river_on(p, g, flow, w, down, shaped); }
