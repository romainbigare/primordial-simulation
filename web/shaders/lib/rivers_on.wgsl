// The channels the ground holds (a part of the ground program, land.wgsl `part rivers`: its twin is no_rivers_on.wgsl, which the
// plates whose tiles hold no channel are drawn with): the channel through a point, its bed, its banks, its water and the
// colour of its water.

// Resolve the monthly cross section of each channel at the point before deciding which one is visible.
// A dry or distant stream may share a texel with an active river. Only overlapping tiles need a second read.
fn course_at(at: vec2f, e: f32, g: Tiled, mouth: f32) -> LandChannel {
  var lc: LandChannel;
  lc.g = g;
  let own = channel_data(g.channel, at);
  lc.q = own.q;
  var raw = own.raw;
  var rock = own.rock;
  lc.cobble = own.raw.x;
  lc.next = Next(g.channel, 0.0);
  var banks = banks_of(lc.q);
  lc.near = g.d < max(CHANNEL_NEAR * banks, line_most(e)) + 2.0 * e;
  if (lc.near) {
    lc.next = next_along(g.channel, at);
    if (lc.next.share > 0.0) {
      let next = channel_data(lc.next.s, at);
      lc.q = mix(lc.q, next.q, lc.next.share);
      rock = mix(rock, next.rock, lc.next.share);
      raw = mix(raw, next.raw, lc.next.share);
    }
    banks = banks_of(lc.q);
  }
  // Pond samples retain zero fall in standing water. Layer views keep the unmodified physical reach.
  lc.rock = mix(raw, rock, select(0.0, 1.0 - mouth, styled()));
  if (g.d > rivers_reach(lc.q, e, g.texel)) { return lc; }
  lc.ch = channel_of(g, lc.q, banks, mouth);
  lc.line = line_of(lc.q, e);
  lc.edges = vec2f(lc.ch.water, lc.ch.bed);
  if (lc.near && g.d <= BED_OUT.x * lc.ch.bed + BED_OUT.y + 2.0 * e) { lc.edges = channel_edges(lc.ch, e); }
  return lc;
}

// Signed distance inside the actual water and its enclosing bed. At distant zoom a channel is just a line.
fn inside_course(lc: LandChannel, e: f32) -> f32 {
  if (!lc.near || lc.ch.water <= 0.0) { return -NO_LINE_M; }
  let bank = max(lc.edges.y, lc.line) - lc.g.d;
  let water = lc.edges.x - abs(lc.g.sd - lc.ch.middle);
  return mix(bank, min(water, bank), bed_open(lc.ch, lc.line, e));
}

fn land_channel(at: vec2f, e: f32, g: Tiled) -> LandChannel {
  let mouth = through_band(g, e);
  var own = course_at(at, e, g, mouth);
  if (g.second.z == 0.0) { return own; }
  var other = course_at(at, e, second_ground(g), mouth);
  let a = inside_course(own, e);
  let b = inside_course(other, e);
  if (b > a || (b == a && other.q > own.q)) {
    let first = own;
    own = other;
    other = first;
  }
  if (other.ch.water > 0.0) {
    own.other.damp = riparian(other.g, other.ch, other.line, e);
    if (other.near) {
      let c = other.ch;
      let thread = abs(other.g.sd - c.middle);
      let half = other.edges.x;
      let x = clamp((other.g.sd - c.middle) * c.outer / max(half, 1e-6), -1.0, 1.0);
      own.other.profile = vec4f(half, thread, depth_across(c, x), max(other.edges.y, other.line));
      own.other.bank = other.g.d - own.other.profile.w;
      own.other.down = other.g.down;
    }
  }
  return own;
}

// The spots of a point (`out`) with its channel's marks on them: the damp of its riparian strip, the height over the water of its banks,
// and where it is drawn its water, bars and banks (river_spots.wgsl).
fn rivers_on(out0: Spots, lg: LandGround, lc: LandChannel, w: LandWater, shore_over: f32, stones: Stones, at: vec2f, e: f32, bed: BedSeen) -> Spots {
  var out = out0;
  let g = lg.g;
  let ch = w.ch;
  if (out.dry.depth <= 0.0) { out.damp = max(riparian(g, ch, lc.line, e), lc.other.damp); }
  // A channel is drawn on the land and through the band of shallows of the liquid it runs into, no farther.
  if (ch.water <= 0.0 || w.mouth >= 1.0) { return out; }
  if (out.dry.depth <= 0.0) { out.dry.over = shore_over; }
  if (!lc.near) { return out; }
  var r = river_spots(out, g, ch, lc.q, stones.moved, stones.fall, lc.line, w.mouth, lc.other, lc.edges, bed);
  // The riparian strip shades exposed soil only.
  if (r.share <= 0.0) { return r; }
  r.damp *= 1.0 - r.share;
  // A channel's water carries its sample's load, grown along it as its discharge is.
  r.wet.load = max(mix(load_of(lg.reach), load_of(lc.next.s), lc.next.share), land.reach.w * out.dry.mud);
  return r;
}

// The colour of a channel's water over ground `g` (river_water.wgsl `river_on`).
fn river_colour(p: Spot, g: Ground, flow: vec3f, w: vec2f, down: vec2f, shaped: f32) -> Shaded { return river_on(p, g, flow, w, down, shaped); }
