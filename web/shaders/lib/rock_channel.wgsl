// The sample next along the channel of sample `s` from the point `at` (m from the map's north-west corner), and the
// share of the way from `s`'s centre to that one's the point lies (0: none): a channel's numbers grow evenly from one
// sample's centre to the next one's along it (`links_of`), so its width has no step where two samples meet; a
// tributary keeps its own to its join; the discharge grown is what runs through the line (`discharge_through`), so a
// river leaving a lake is as wide as it runs from the shore on.
struct Next { s: vec2i, share: f32 }
fn next_along(s: vec2i, at: vec2f) -> Next {
  var next = Next(s, 0.0);
  if (s.x < 0) { return next; }
  let links = links_of(s);
  let p = at / (land.map.x * exp2(land.map.w - land.samples.z)) - (vec2f(s) + 0.5);
  for (var k = 0; k < 2; k++) {
    // Down the channel (not into the channel a tributary joins), then up its main way.
    let code = select(links / LINK_UP, links % LINK_UP, k == 0);
    if (code <= 0 || code > 8) { continue; }
    let n = select(code, code - 1, code <= 4);
    let step = vec2i(n % 3, n / 3) - 1;
    let a = min(dot(p, vec2f(step)) / f32(dot(step, step)), 1.0);
    if (a > next.share) { next = Next(s + step, a); }
  }
  return next;
}

// What runs through the line of sample `s` drawn on the land, m³/s: its own discharge, or where its reach has no
// slope (a pond's sample: the body passes the liquid, laws.md 1.2, and its samples' channels carry little) the largest
// of that and the discharges of the samples down its way, up to `POND_STEPS` of them, so the line from where a lake's
// drawn water ends to its outlet carries what leaves the lake: the shore drawn lies up to a few samples from the
// samples' own (view/src/ground/shore.rs `MOUTH_MOST`).
fn discharge_through(s: vec2i) -> f32 {
  var q = discharge_of(s);
  var k = s;
  for (var n = 0; n < POND_STEPS; n++) {
    if (k.x < 0 || stone_and_fall(k).y > 0.0) { break; }
    let code = links_of(k) % LINK_UP;
    if (code <= 0) { break; }
    let c = (code - 1) % 8 + 1;
    let step = select(c, c - 1, c <= 4);
    k += vec2i(step % 3, step / 3) - 1;
    q = max(q, discharge_of(k));
  }
  return q;
}

// What runs through the channel at a point `at` of ground `g`, m³/s (`Tiled.channel`, `next_along`).
fn discharge_at(g: Tiled, at: vec2f) -> f32 {
  let s = g.channel;
  let n = next_along(s, at);
  return mix(discharge_through(s), discharge_through(n.s), n.share);
}

// A channel's bed is as wide as the flow that shapes it, its floods: the bankfull discharge, the flood of every year or
// two, `land.reach.y` times the mean flow (view/src/ground/bends.rs `FLOOD`). The half width of the bed of a channel
// that carries `q` m³/s this month, m: the channel law's (flow/channel.rs) at that many times it.
fn banks_of(q: f32) -> f32 { return 0.5 * land.channel.x * pow(land.reach.y * q, land.channel.y); }

// At one place a channel's water grows wider with its discharge far less than from channel to channel (view/src/ground/
// bends.rs `STATION_EXP`): at its mean flow the water is `land.reach.z` of the bed its floods cut wide.
// A bed's width varies along it by up to `BED_VARY` either way, over lengths of `BED_VARY_M` (the second half as
// strong), each a whole share of the length the place along a channel is kept modulo. (Farther from the line than
// `BED_NEAR` of the bed's half widths the width is the law's: nothing drawn there tells the two apart, and no noise is
// read.)
const BED_VARY = 0.22; const BED_VARY_M = vec2f(32.0, 8.0); const BED_NEAR = 4.0;
// In a draw seen from afar (draw.wgsl `least_e`), a bed's half width is taken as no more than this, m (the bed of a
// river of some 300 m³/s): what of a bed that wide cannot show at the draw's pixels is skipped.
const BED_MOST_M = 60.0;
// A channel's bed is as wide as its floods make it (`banks_of`). This month's water runs in it between bars of washed
// gravel (lib/river.wgsl `reach_at`). Where the bed takes under `BED_PX` pixels it is all water.
const BED_PX = 3.0;
// Whether no bed takes `BED_PX` pixels in the draw: its shape does not show, and its half width is its fitted one.
fn bed_unseen() -> bool { return BED_PX * least_e() >= BED_MOST_M; }
// A bend shows from where the line has swung `BEND_OFF.x` of the bed's half width from its line without bends
// (`Tiled.lean`), and is full from `BEND_OFF.y`: at its apex. There the water is a pool against the outer bank,
// `POOL_NARROW` narrower, over a bar on the inside (Leopold and Wolman 1960); where the line crosses over between two
// bends it is a riffle, `RIFFLE_WIDE` wider and shallower, across the whole bed.
const BEND_OFF = vec2f(0.5, 3.0); const POOL_NARROW = 0.2; const RIFFLE_WIDE = 0.3;
// A pool moves toward the outer bank with its bend. Its middle shifts at most this fraction of the
// water's half width so the thalweg stays wet as the bend turns and the shore breaks into gravel.
const POOL_SHIFT = 0.45;
// In a full bend the pool's deepest lies toward the outer bank: across the water the bed's parabola leans by this much
// (its depth times 1 + `POOL_SKEW` × the share of the way to the outer edge).
const POOL_SKEW = 0.8;

// Value noise over a channel's reach, of stream `k`, -1..1: at `along` m along its line, in cells about `cell` m long
// (as many whole ones as fit nearest in the length the place along is kept modulo, each stretched to fill it, so it
// comes again with no break where the place wraps), and `across` cells across it.
fn noise_reach(along: f32, cell: f32, across: f32, k: i32) -> f32 {
  let n = i32(max(round(land.reach.x / cell), 1.0));
  let p = vec2f(along * f32(n) / land.reach.x, across);
  let i = vec2i(floor(p));
  let f = p - floor(p);
  let u = f * f * (3.0 - 2.0 * f);
  let x = vec2i(((i.x % n) + n) % n, (((i.x + 1) % n) + n) % n);
  let v = vec4f(f32(lowbias(vec2i(x.x, i.y), k)), f32(lowbias(vec2i(x.y, i.y), k)), f32(lowbias(vec2i(x.x, i.y + 1), k)), f32(lowbias(vec2i(x.y, i.y + 1), k))) * (2.0 / 4294967296.0) - 1.0;
  return mix(mix(v.x, v.y, u.x), mix(v.z, v.w, u.x), u.y);
}

// A channel widens into the standing liquid it runs into: its bed and its water grow evenly to `MOUTH_FLARE` wider (and
// its water that much shallower) across that liquid's band of shallows (land_state.wgsl `through_band`), none of it on the
// land; and it opens toward that liquid on the land too, as a funnel: from where its ground lies `MOUTH_OPENS.x` times
// its middle's depth over the liquid's level, to `MOUTH_OPENS.y` of that flare at the water's edge (the backwater of
// the standing liquid slows the flow and spreads it: a gentle reach opens over a long way, a steep one at the shore).
// A channel that moves no stones of `BAR_SAND_STONE` m carries sand and silt alone.
const MOUTH_FLARE = 1.5; const MOUTH_OPENS = vec2f(3.0, 0.4);
const BAR_SAND_STONE = 0.03;

// A channel at a point of ground `g`, of this month's discharge `q`, m³/s: the half width of its bed on the point's
// side of its line, m (`banks_of`, varied along it); the half width of this month's
// water, m, and where its middle lies across the line (as `Tiled.sd`), m: against the outer bank in a bend; its mean
// depth by the channel law, m, and what the depth there is of the law's (a pool is deeper, a riffle shallower: the same
// flow through a narrower or a wider water); how much of a bend the place is, 0..1; and the side its outer bank lies
// on (the sign of `Tiled.sd` there); and the half width the channel law gives its bed, m (`banks_of`).
struct Channel { bed: f32, water: f32, middle: f32, mean: f32, deep: f32, bend: f32, outer: f32, law: f32 }
fn channel_at(g: Tiled, q: f32) -> Channel { return channel_of(g, q, banks_of(q), through_band(g, 0.0)); }
// The height of ground `g` over the nearest water, standing or running, m: over the standing liquid's level `over`
// (land_state.wgsl `over_ponds`), or over channel `ch`'s water as its banks rise from its edge, as far as the channel shows
// (`shown`, 0..1). A texel holds the line of one channel, out to its bed and `CLAIM_TEXELS` past it (view/src/ground/
// channels.rs), and past that it holds another's, so the channel's reach `held` (1 to 0) ends over `BANK_FADE_M` m
// (a texel at least) past its bed. The height there counts the more the less of the point is the channel's, as
// `over_ponds` does: the banks' height divided by `held`, not a blend with `over` (up to `NO_LIQUID_M`, which would
// swamp the banks' height at once), so a shore that reads this height (the reeds' band) fades over those metres, not
// along the texels' sides. (A flat valley's bank rises slowly, over metres: the height is the least of the two.)
const BANK_FADE_M = 3.0;
fn over_water(g: Tiled, ch: Channel, over: f32, shown: f32) -> f32 {
  if (ch.water <= 0.0) { return over; }
  let away = abs(g.sd - ch.middle);
  let held = 1.0 - smoothstep(ch.bed, ch.bed + max(g.texel, BANK_FADE_M), away);
  if (held <= 0.0) { return over; }
  return mix(over, min(over, max(away - ch.water, 0.0) * max(length(g.slope), ch.mean / max(ch.water, 1e-6)) / held), shown);
}
// (The same, of a channel whose bed the law makes `banks` m half wide, `mouth` of the way through the band of shallows
// of the liquid it runs into.)
fn channel_of(g: Tiled, q: f32, banks: f32, mouth: f32) -> Channel {
  if (q <= 0.0) { return Channel(0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 1.0, 0.0); }
  // (On the land beside a pond, how near its level the ground lies: `MOUTH_OPENS`.)
  var nearing = 0.0;
  if (g.water.y > 0.0) { nearing = 1.0 - ease(0.0, MOUTH_OPENS.x * BED_MIDDLE * land.channel.z * pow(q, land.channel.w), over_ponds(g, 0.0)); }
  let flare = 1.0 + MOUTH_FLARE * max(mouth, MOUTH_OPENS.y * nearing);
  let law = banks * flare;
  var vary = 1.0;
  if (!bed_unseen() && g.d < BED_NEAR * law) { vary += BED_VARY * (noise_reach(g.along, BED_VARY_M.x, 0.0, 68) + 0.5 * noise_reach(g.along, BED_VARY_M.y, 0.0, 69)) / 1.5; }
  let bend = ease(BEND_OFF.x * law, BEND_OFF.y * law, abs(g.lean));
  let outer = select(1.0, -1.0, g.lean < 0.0);
  let bed = law * vary;
  let wide = mix(1.0 + RIFFLE_WIDE, 1.0 - POOL_NARROW, bend);
  let water = min(law * vary * land.reach.z * wide, law * vary);
  let middle = outer * bend * min(bed - water, POOL_SHIFT * water);
  return Channel(bed, water, middle, land.channel.z * pow(q, land.channel.w) / flare, 1.0 / wide, bend, outer, banks);
}

// The depth of the bed of channel `c` under its water's surface, m, the share `x` of the way across the water from its
// middle to its outer edge (-1 at its inner edge): a parabola across the water, as deep at its middle as its mean
// depth makes it (`BED_MIDDLE`), leaning to the outer bank in a bend (`POOL_SKEW`), so the water is deepest in its
// thread and its banks catch the light.
fn depth_across(c: Channel, x: f32) -> f32 {
  return BED_MIDDLE * c.mean * c.deep * (1.0 - x * x) * (1.0 + POOL_SKEW * c.bend * x);
}

// The depth of the bed of channel `c` under its water's surface at the point of ground `g`, m (`depth_across`): none
// where the point is standing liquid's (the share of it that is: a body's floor is its own, and no channel is cut
// into it).
fn depth_in(g: Tiled, c: Channel) -> f32 {
  return depth_across(c, clamp((g.sd - c.middle) * c.outer / max(c.water, 1e-6), -1.0, 1.0)) * (1.0 - g.water.y);
}

// Another channel at a confluence. Both lines use the tile's segment list, even for a stream narrower than a
// texel. Its sample and list index occupy the third plane (view/src/ground/segment.rs).
@group(0) @binding(24) var others: texture_2d_array<f32>;

// Water half width, distance to the segment, centre depth and bed half width in metres, and downstream direction.
struct Junction { profile: vec4f, down: vec2f }
fn other_of(at: vec2f) -> Junction {
  var join: Junction;
  let page = page_at(at);
  if (page.x < 0.0) { return join; }
  let layer = i32(page.x);
  let t = textureLoad(tile_of, vec2i(layer, 0), 0);
  let texel = land.map.x / exp2(t.x - land.map.w);
  let point = at / texel - (t.yz * land.tiles.x - land.tiles.y);
  let n = clamp(vec2i(floor(point)), vec2i(0), vec2i(textureDimensions(others)) - 1);
  let o = textureLoad(others, n, layer, 0);
  let index = piece_index(o.y);
  if (index == 0u) { return join; }
  let sample = sample_of(n, t.x, t.yz, i32(o.x + 0.5));
  let next = next_along(sample, at);
  let q = mix(discharge_through(sample), discharge_through(next.s), next.share);
  if (q <= 0.0) { return join; }
  let piece = piece_of(index, layer);
  let distance = abs(segment_sd(piece, point).x) * texel;
  let bed = banks_of(q);
  join.profile = vec4f(min(bed * land.reach.z * (1.0 + RIFFLE_WIDE), bed), distance, BED_MIDDLE * land.channel.z * pow(q, land.channel.w), bed);
  join.down = (piece.zw - piece.xy) / max(length(piece.zw - piece.xy), 1e-6);
  return join;
}

// Half widths of running water and its flood bed in metres. Roots and water follow the same
// bank, down to the finest gravel that the current pixel resolves.
const RAG_M = vec3f(9.0, 2.6, 0.8); const RAG_SHARE = 0.3; const RAG_MOST_M = 3.0;
fn channel_edges(c: Channel, e: f32) -> vec2f {
  var half = c.water;
  var banks = c.bed;
  // The edges' raggedness shows where the water takes a few pixels.
  if (c.water > e) {
    var edge = 0.0;
    var bank_edge = 0.0;
    // Octaves each weaker than the last, each read only where it shows.
    let coarse = shows_at(RAG_M.x, e);
    if (coarse > 0.0) { edge += coarse * noise_l(lat_turned(RAG_M.x, vec2f(0.0)), 66).x; bank_edge += coarse * noise_l(lat_turned(RAG_M.x, vec2f(11.0)), 70).x; }
    let fine = 0.5 * shows_at(RAG_M.y, e);
    if (fine > 0.0) { edge += fine * noise_l(lat_turned(RAG_M.y, vec2f(0.0)), 67).x; bank_edge += fine * noise_l(lat_turned(RAG_M.y, vec2f(11.0)), 71).x; }
    let finest = 0.3 * shows_at(RAG_M.z, e);
    if (finest > 0.0) {
      let grit = finest * noise_l(lat_turned(RAG_M.z, vec2f(0.0)), 72).x;
      edge += grit;
      bank_edge += grit;
    }
    half += min(RAG_SHARE * half, RAG_MOST_M) * edge;
    banks += min(RAG_SHARE * banks, RAG_MOST_M) * bank_edge;
  }
  return vec2f(half, banks);
}
